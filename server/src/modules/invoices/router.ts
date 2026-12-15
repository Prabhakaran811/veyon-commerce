import { Router, type RequestHandler, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { Prisma, type Invoice, type PrismaClient } from "../../generated/prisma/client";
import { requireAuth, requireCsrf, requireRole, getIdentity } from "../../middleware/auth";
import { ApiError, sendData } from "../../utils/response";
import type { AuthService } from "../auth/service";
import { parse } from "../customer-account/service";
import { exportRows } from "../orders/documents";
import { invoiceSettings, invoiceText } from "./validation";
import { issueInvoice, previewInvoice, readInvoiceSettings, saveInvoiceSettings, type InvoiceSnapshot } from "./service";
import { loadInvoicePdf, prepareInvoicePdf } from "./storage";

const admin="/admin/invoices",settings="/admin/settings/invoice";
const number=z.string().regex(/^VEY-ORD-\d{4}-\d{6,10}$/);
const query=z.object({
  page:z.coerce.number().int().min(1).max(10000).default(1),
  limit:z.coerce.number().int().min(1).max(100).default(25),
  search:invoiceText(100).optional(),
  from:z.iso.date().optional(),to:z.iso.date().optional(),
  type:z.enum(["B2B_TAX","B2C_TAX","BILL_OF_SUPPLY","COMMERCIAL"]).optional(),
  format:z.enum(["csv","xlsx"]).optional(),
}).strict();
const missing=()=>new ApiError(404,"INVOICE_NOT_FOUND","Invoice is unavailable.");
const day=(date:string)=>new Date(date+"T00:00:00+05:30");
const record=(invoice:Invoice & {order?:{number:string}})=>({
  id:invoice.id,number:invoice.number,type:invoice.type,issuedAt:invoice.issuedAt,
  orderNumber:invoice.order?.number??(invoice.snapshot as InvoiceSnapshot).orderNumber,buyerName:invoice.buyerName,
  buyerGstin:invoice.buyerGstin,placeOfSupply:invoice.placeOfSupply,subtotal:invoice.subtotal.toFixed(2),
  tax:invoice.tax.toFixed(2),total:invoice.total.toFixed(2),pdfStatus:invoice.pdfStatus,
});
const include={order:{select:{number:true}}} satisfies Prisma.InvoiceInclude;
const dateWhere=(from?:string,to?:string)=>({
  ...(from?{gte:day(from)}:{}),...(to?{lt:new Date(day(to).getTime()+86400000)}:{}),
});
function filters(q:z.output<typeof query>):Prisma.InvoiceWhereInput{
  const search=q.search;
  return {type:q.type,issuedAt:dateWhere(q.from,q.to),...(search?{OR:[
    {number:{contains:search,mode:"insensitive"}},{buyerName:{contains:search,mode:"insensitive"}},
    {buyerGstin:{contains:search,mode:"insensitive"}},{order:{number:{contains:search,mode:"insensitive"}}},
  ]}:{})};
}
function sendPdf(res:Response,invoice:Invoice,bytes:Buffer) {
  res.type("application/pdf").attachment(invoice.number.replaceAll("/","-")+".pdf").send(bytes);
}

export function invoicesRouter(database:PrismaClient|undefined,auth:AuthService) {
  const router=Router();
  const db=()=>{
    if(!database)throw new ApiError(503,"INVOICES_UNAVAILABLE","Invoice service is unavailable.");
    return database;
  };
  const user=(res:Response)=>getIdentity(res).user.id;
  const guard=rateLimit({windowMs:60000,limit:60,standardHeaders:"draft-8",legacyHeaders:false});
  const secure:RequestHandler=(_req,res,next)=>{
    res.setHeader("Cache-Control","private, no-store");next();
  };
  const staff=[secure,guard,requireAuth(auth),requireRole("SUPER_ADMIN")];
  const accountGuard:RequestHandler=(req,res,next)=>{
    const expected=req.get("X-VEYON-Account");
    if(expected&&expected!==user(res)){next(new ApiError(409,"ACCOUNT_CHANGED","The signed-in account changed."));return;}
    next();
  };
  const customer=[secure,guard,requireAuth(auth),requireRole("CUSTOMER","BUSINESS_CUSTOMER"),accountGuard];
  router.use([admin,settings],staff);
  router.use("/account/invoices",customer);
  router.get(settings,async(req,res)=>sendData(req,res,await readInvoiceSettings(db())));
  router.patch(settings,requireCsrf,async(req,res)=>{
    const body=parse(z.object({version:z.number().int().min(0),value:invoiceSettings}).strict(),req.body);
    sendData(req,res,await saveInvoiceSettings(db(),body.version,body.value));
  });
  const order="/admin/orders/:orderNumber/invoice";
  router.post(order+"/preview",...staff,requireCsrf,async(req,res)=>{
    sendData(req,res,await previewInvoice(db(),parse(number,req.params.orderNumber)));
  });
  router.post(order+"/issue",...staff,requireCsrf,async(req,res)=>{
    const {revision}=parse(z.object({revision:z.string().regex(/^[a-f0-9]{64}$/)}).strict(),req.body);
    const invoice=await issueInvoice(db(),parse(number,req.params.orderNumber),user(res),revision);
    await prepareInvoicePdf(db(),invoice);
    sendData(req,res,record(await db().invoice.findUniqueOrThrow({where:{id:invoice.id}})));
  });
  router.get(order,...staff,async(req,res)=>{
    const invoice=await db().invoice.findFirst({where:{order:{number:parse(number,req.params.orderNumber)}}});
    sendData(req,res,invoice?record(invoice):null);
  });
  router.get(admin+"/summary",async(req,res)=>{
    const q=parse(query,req.query);
    const grouped=await db().invoice.groupBy({by:["type"],where:filters(q),_count:{_all:true},_sum:{subtotal:true,tax:true,total:true}});
    sendData(req,res,grouped.map(row=>({type:row.type,count:row._count._all,subtotal:row._sum.subtotal?.toFixed(2),tax:row._sum.tax?.toFixed(2),total:row._sum.total?.toFixed(2)})));
  });
  router.get(admin+"/export",async(req,res)=>{
    const q=parse(query,req.query);
    const where=filters(q);
    const count=await db().invoice.count({where});
    if(count>10000)throw new ApiError(400,"EXPORT_RANGE_TOO_LARGE","Narrow the date range to export at most 10,000 invoices.");
    const rows=await db().invoice.findMany({where,orderBy:[{issuedAt:"desc"},{id:"asc"}],take:10000,include});
    await exportRows(res,"invoice-register",q.format,["Number","Order","Issued","Type","Buyer","GSTIN","Place of supply","Subtotal","Tax","Total","PDF"],
      rows.map(invoice=>[invoice.number,invoice.order.number,invoice.issuedAt.toISOString(),invoice.type,invoice.buyerName,
        invoice.buyerGstin??"",invoice.placeOfSupply,invoice.subtotal.toFixed(2),invoice.tax.toFixed(2),invoice.total.toFixed(2),invoice.pdfStatus]));
  });
  router.get(admin+"/reports/:report",async(req,res)=>{
    const report=parse(z.enum(["gst-summary","hsn-summary","state-summary"]),req.params.report);
    const q=parse(query,req.query);
    const where=filters(q);
    if(await db().invoice.count({where})>10000)throw new ApiError(400,"REPORT_RANGE_TOO_LARGE","Narrow the report to at most 10,000 invoices.");
    const rows=await db().invoice.findMany({where,take:10000,select:{snapshot:true,placeOfSupply:true,subtotal:true,tax:true}});
    const groups=new Map<string,{subtotal:Prisma.Decimal;tax:Prisma.Decimal;quantity:number}>();
    function add(key:string,subtotal:string|Prisma.Decimal,tax:string|Prisma.Decimal,quantity:number){
      const value=groups.get(key)??{subtotal:new Prisma.Decimal(0),tax:new Prisma.Decimal(0),quantity:0};
      groups.set(key,{subtotal:value.subtotal.plus(subtotal),tax:value.tax.plus(tax),quantity:value.quantity+quantity});
    }
    for(const row of rows){
      if(report==="state-summary"){add(row.placeOfSupply,row.subtotal,row.tax,0);continue;}
      const snapshot=row.snapshot as InvoiceSnapshot;
      for(const item of snapshot.items)add(report==="hsn-summary"?(item.hsn??"HSN missing")+" / "+item.unit+" / "+item.price.gstRate+"%":item.price.gstRate+"%",item.taxable,item.gst,item.quantity);
      if(report==="gst-summary")for(const charge of snapshot.charges){
        const rate=charge.taxes.reduce((total,part)=>total.plus(part.rate),new Prisma.Decimal(0));
        add(rate.toFixed(2)+"%",charge.taxable,charge.gst,0);
      }
    }
    const reportRows=[...groups].sort(([a],[b])=>a.localeCompare(b)).map(([group,value])=>({
      group,subtotal:value.subtotal.toFixed(2),tax:value.tax.toFixed(2),quantity:value.quantity,
    }));
    if(q.format){await exportRows(res,report,q.format,["Group","Subtotal","Tax","Quantity"],reportRows.map(row=>[row.group,row.subtotal,row.tax,String(row.quantity)]));return;}
    sendData(req,res,reportRows);
  });
  for(const [path,isCustomer] of [[admin,false],["/account/invoices",true]] as const){
    router.get(path,async(req,res)=>{
      const q=parse(query,req.query);
      const where={...filters(q),...(isCustomer?{order:{customerId:user(res)}}:{})};
      const [rows,total]=await Promise.all([
        db().invoice.findMany({where,orderBy:[{issuedAt:"desc"},{id:"asc"}],skip:(q.page-1)*q.limit,take:q.limit,include}),db().invoice.count({where}),
      ]);
      sendData(req,res,{items:rows.map(record),total,page:q.page,limit:q.limit});
    });
  }
  const adminInvoice=async(id:unknown)=>await db().invoice.findUnique({where:{id:parse(z.uuid(),id)}})??(()=>{throw missing();})();
  router.get(admin+"/:id",async(req,res)=>{
    const invoice=await adminInvoice(req.params.id);
    sendData(req,res,{...record(invoice),snapshot:invoice.snapshot});
  });
  router.get(admin+"/:id/history",async(req,res)=>{
    const invoice=await adminInvoice(req.params.id);
    sendData(req,res,await db().invoiceActivity.findMany({where:{invoiceId:invoice.id},orderBy:{createdAt:"desc"},take:100}));
  });
  router.post(admin+"/:id/correction-request",requireCsrf,async(req,res)=>{
    const invoice=await adminInvoice(req.params.id);
    const {reason}=parse(z.object({reason:invoiceText(500).pipe(z.string().min(5))}).strict(),req.body);
    sendData(req,res.status(201),await db().invoiceActivity.create({data:{invoiceId:invoice.id,actor:user(res),action:"CORRECTION_REQUESTED",reason}}));
  });
  router.post(admin+"/:id/retry-pdf",requireCsrf,async(req,res)=>{
    const invoice=await adminInvoice(req.params.id);
    await prepareInvoicePdf(db(),invoice);
    sendData(req,res,record(await adminInvoice(invoice.id)));
  });
  router.get(admin+"/:id/pdf",async(req,res)=>{
    const invoice=await adminInvoice(req.params.id);
    sendPdf(res,invoice,await loadInvoicePdf(invoice));
  });
  const buyerOrder="/orders/:orderNumber/invoice";
  router.get(buyerOrder,...customer,async(req,res)=>{
    const owned=await db().order.findFirst({
      where:{customerId:user(res),number:parse(number,req.params.orderNumber)},select:{invoice:true},
    });
    if(!owned)throw missing();
    sendData(req,res,owned.invoice?record(owned.invoice):null);
  });
  router.get(buyerOrder+"/pdf",...customer,async(req,res)=>{
    const invoice=await db().invoice.findFirst({where:{order:{customerId:user(res),number:parse(number,req.params.orderNumber)}}});
    if(!invoice)throw missing();
    sendPdf(res,invoice,await loadInvoicePdf(invoice));
  });
  return router;
}
