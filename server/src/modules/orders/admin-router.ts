import { z } from "zod";
import type { Router, Request, Response } from "express";
import { Prisma, type PrismaClient } from "../../generated/prisma/client";
import { getIdentity } from "../../middleware/auth";
import { ApiError, sendData } from "../../utils/response";
import { parse } from "../customer-account/service";
import { actions, adminAction, availableActions, collectionInput, plain, recordCollection, recordSettlement, resolveCollection, settlementInput, verifySettlement } from "./operations";
import { orderByNumber, present } from "./service";
import { exportRows, packingSlip, shippingLabel } from "./documents";
import { env } from "../../config/env";
import { invoiceConflict, issueInvoice, readInvoiceSettings } from "../invoices/service";
import { prepareInvoicePdf } from "../invoices/storage";

const number=z.string().regex(/^VEY-ORD-\d{4}-\d{6,10}$/);
const base="/admin/orders/:orderNumber", payments="/admin/payments";
const paging=z.object({page:z.coerce.number().int().min(1).max(1000).default(1),limit:z.coerce.number().int().min(1).max(100).default(30),
  status:z.string().max(40).optional(),provider:z.string().trim().max(100).optional(),search:z.string().trim().max(100).optional(),
  from:z.iso.date().optional(),to:z.iso.date().optional(),format:z.enum(["csv","xlsx"]).optional()}).strict();
type Query=z.output<typeof paging>;
const day=(d:string)=>new Date(d+"T00:00:00+05:30");
const range=(q:Query)=>({...(q.from?{gte:day(q.from)}:{}),...(q.to?{lt:new Date(day(q.to).getTime()+86400000)}:{})});
const items=(q:Query)=>({skip:(q.page-1)*q.limit,take:q.limit});
const money=(v:Prisma.Decimal|null|undefined)=>v?.toFixed(2)??"0.00";
const zero=()=>new Prisma.Decimal(0);

export function adminOperations(router:Router,db:()=>PrismaClient){
  const actor=(res:Response)=>getIdentity(res).user.id;
  const orderNumber=(req:Request)=>parse(number,req.params.orderNumber);
  const row=(req:Request)=>orderByNumber(db(),orderNumber(req));
  router.get("/admin/orders/analytics",async(req,res)=>{
    const q=parse(z.object({from:z.iso.date(),to:z.iso.date(),group:z.enum(["day","week","month"]).default("day")}).strict(),req.query);
    const end=new Date(day(q.to).getTime()+86400000),start=day(q.from);
    if(end<=start||end.getTime()-start.getTime()>367*86400000)throw new ApiError(400,"INVALID_REPORT_RANGE","Select a date range within one year.");
    const [rows,statuses,collections,settled]=await Promise.all([
      db().$queryRaw<{period:string;orders:number;value:Prisma.Decimal;cancelled:number}[]>`
        SELECT to_char(date_trunc(${q.group}, ("placedAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata'),'YYYY-MM-DD') period,
          count(*)::int orders,coalesce(sum(payable) FILTER (WHERE status NOT IN ('CANCELLED','REJECTED','EXPIRED') AND fulfillment<>'RETURNED'),0) value,
          count(*) FILTER (WHERE status IN ('CANCELLED','REJECTED'))::int cancelled
        FROM "Order" WHERE "placedAt">=${start} AND "placedAt"<${end} GROUP BY 1 ORDER BY 1`,
      db().order.groupBy({by:["status","fulfillment"],where:{placedAt:{gte:start,lt:end}},_count:{_all:true}}),
      db().$queryRaw<{period:string;collected:Prisma.Decimal}[]>`
        SELECT to_char(date_trunc(${q.group}, ("resolvedAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata'),'YYYY-MM-DD') period,
        sum(amount) collected FROM "CodCollection" WHERE status='VERIFIED' AND "resolvedAt">=${start} AND "resolvedAt"<${end} GROUP BY 1 ORDER BY 1`,
      db().codSettlement.aggregate({where:{verifiedAt:{gte:start,lt:end}},_sum:{net:true,gross:true,deductions:true}}),
    ]);
    sendData(req,res,{rows:rows.map(r=>({...r,value:money(r.value)})),statuses:statuses.map(r=>({status:r.status,fulfillment:r.fulfillment,count:r._count._all})),
      collections:collections.map(r=>({...r,collected:money(r.collected)})),received:money(settled._sum.net),deductions:money(settled._sum.deductions)});
  });
  router.get(base+"/timeline",async(req,res)=>sendData(req,res,present(await row(req),true).history));
  router.get(base+"/available-actions",async(req,res)=>sendData(req,res,availableActions(await row(req))));
  router.get(base+"/notes",async(req,res)=>{
    const order=await row(req);
    sendData(req,res,await db().orderAdminAction.findMany({where:{orderId:order.id,action:"notes"},orderBy:{createdAt:"desc"},take:100}));
  });
  router.get(base+"/operations",async(req,res)=>{
    const order=await row(req);
    const [activity,collections]=await Promise.all([
      db().orderAdminAction.findMany({where:{orderId:order.id},orderBy:{createdAt:"desc"},take:100}),
      db().codCollection.findMany({where:{orderId:order.id},orderBy:{createdAt:"desc"},take:100}),
    ]);
    sendData(req,res,{actions:availableActions(order),operations:order.operations,activity,collections});
  });
  for(const action of Object.keys(actions) as (keyof typeof actions)[]){
    router.post(base+"/"+action,async(req,res)=>{
      const body=parse(z.object({key:z.uuid(),value:z.unknown()}).strict(),req.body);
      const payload=parse(actions[action] as z.ZodType<Record<string,unknown>>,body.value);
      if(action==="ship"){
        const order=await row(req);
        const settings=await readInvoiceSettings(db());
        if(availableActions(order).includes("ship")&&(settings.version||env.NODE_ENV==="production")){
          const shipping=(order.snapshot as {shipping?:{pickup?:boolean}}).shipping;
          if(Number(payload.weight)>0&&(typeof shipping?.pickup!=="boolean"||shipping.pickup===(payload.method==="PICKUP"))){
            let invoice=await db().invoice.findUnique({where:{orderId:order.id}});
            if(!invoice&&settings.value.mode==="DISPATCH")invoice=await issueInvoice(db(),order.number,actor(res));
            if(!invoice)throw invoiceConflict("Issue the order invoice before dispatch or pickup.");
            await prepareInvoicePdf(db(),invoice);
            if(!(await db().invoice.findUnique({where:{id:invoice.id}}))?.pdfPath){
              throw invoiceConflict("Store the issued invoice PDF before dispatching this order.");
            }
          }
        }
      }
      sendData(req,res,await adminAction(db(),orderNumber(req),actor(res),body.key,action,payload));
    });
  }
  router.get(base+"/packing-slip",async(req,res)=>{
    const order=await row(req);
    const bytes=await packingSlip(order);
    res.type("application/pdf").set("Content-Disposition",`${req.query.download==="1"?"attachment":"inline"}; filename="${order.number}-packing-slip.pdf"`).send(bytes);
  });
  router.get(base+"/shipping-label",async(req,res)=>{
    const order=await row(req);
    const bytes=await shippingLabel(order);
    res.type("application/pdf").set("Content-Disposition",`inline; filename="${order.number}-shipping-label.pdf"`).send(bytes);
  });
  router.post(base+"/collections",async(req,res)=>sendData(req,res.status(201),await recordCollection(db(),orderNumber(req),actor(res),parse(collectionInput,req.body))));
  const collectionWhere=(q:Query):Prisma.CodCollectionWhereInput=>({
    status:q.status,provider:q.provider?.toLowerCase(),createdAt:range(q),
    ...(q.search?{order:{number:{contains:q.search,mode:"insensitive"}}}:{}),
  });
  const settlementWhere=(q:Query):Prisma.CodSettlementWhereInput=>({
    provider:q.provider?.toLowerCase(),createdAt:range(q),
    ...(q.search?{reference:{contains:q.search,mode:"insensitive"}}:{}),
    ...(q.status?{verifiedAt:q.status==="VERIFIED"?{not:null}:null}:{}),
  });
  router.get(payments+"/collections/export",async(req,res)=>{
    const q=parse(paging,req.query);
    const rows=await db().codCollection.findMany({where:collectionWhere(q),include:{order:{select:{number:true,payable:true,paid:true}}},take:1000,orderBy:{createdAt:"desc"}});
    await exportRows(res,"cod-collections",q.format,["Order","Order amount","Verified paid","Collection amount","Status","Reference","Provider","Recorded"],
      rows.map(r=>[r.order.number,money(r.order.payable),money(r.order.paid),money(r.amount),r.status,r.reference,r.provider,r.createdAt.toISOString()]));
  });
  router.get(payments+"/settlements/export",async(req,res)=>{
    const q=parse(paging,req.query);
    const rows=await db().codSettlement.findMany({where:settlementWhere(q),take:1000,orderBy:{createdAt:"desc"}});
    await exportRows(res,"cod-settlements",q.format,["Reference","Provider","Gross","Deductions","Net","Verified","Recorded"],
      rows.map(r=>[r.reference,r.provider,money(r.gross),money(r.deductions),money(r.net),r.verifiedAt?"Yes":"Pending",r.createdAt.toISOString()]));
  });
  router.get(payments+"/collections/summary",async(_req,res)=>{
    const groups=await db().codCollection.groupBy({by:["status"],_sum:{amount:true},_count:{_all:true}});
    sendData(_req,res,groups.map(r=>({status:r.status,amount:money(r._sum.amount),count:r._count._all})));
  });
  router.get(payments+"/collections",async(req,res)=>{
    const q=parse(paging,req.query),where=collectionWhere(q);
    const [rows,total]=await Promise.all([db().codCollection.findMany({where,include:{order:{select:{number:true}}},...items(q),orderBy:{createdAt:"desc"}}),db().codCollection.count({where})]);
    sendData(req,res,{items:rows,total,page:q.page,limit:q.limit});
  });
  router.get(payments+"/collections/:id",async(req,res)=>{
    const value=await db().codCollection.findUnique({where:{id:parse(z.uuid(),req.params.id)},include:{allocations:true,order:{select:{number:true}}}});
    if(!value)throw new ApiError(404,"COLLECTION_NOT_FOUND","Collection not found.");
    sendData(req,res,value);
  });
  for(const action of ["verify","reject","reverse"] as const)router.post(payments+"/collections/:id/"+action,async(req,res)=>{
    const data=parse(z.object({reason:plain,confirmed:z.literal(true)}).strict(),req.body);
    sendData(req,res,await resolveCollection(db(),parse(z.uuid(),req.params.id),actor(res),action,data.reason));
  });
  router.get(payments+"/settlements",async(req,res)=>{
    const q=parse(paging,req.query),where=settlementWhere(q);
    const [rows,total]=await Promise.all([db().codSettlement.findMany({where,include:{items:true},...items(q),orderBy:{createdAt:"desc"}}),db().codSettlement.count({where})]);
    sendData(req,res,{items:rows,total,page:q.page,limit:q.limit});
  });
  router.get(payments+"/settlements/:id",async(req,res)=>{
    const value=await db().codSettlement.findUnique({where:{id:parse(z.uuid(),req.params.id)},include:{items:true}});
    if(!value)throw new ApiError(404,"SETTLEMENT_NOT_FOUND","Settlement not found.");
    sendData(req,res,value);
  });
  router.post(payments+"/settlements",async(req,res)=>sendData(req,res.status(201),await recordSettlement(db(),actor(res),parse(settlementInput,req.body))));
  router.post(payments+"/settlements/:id/verify",async(req,res)=>{
    parse(z.object({confirmed:z.literal(true)}).strict(),req.body);
    sendData(req,res,await verifySettlement(db(),parse(z.uuid(),req.params.id),actor(res)));
  });
  router.get(payments+"/reconciliation",async(req,res)=>{
    const q=parse(paging,req.query);
    const where:Prisma.OrderWhereInput={paymentMethod:"COD",placedAt:range(q),
      ...(q.search?{number:{contains:q.search,mode:"insensitive"}}:{}),
      ...(q.provider||q.status?{collections:{some:{provider:q.provider?.toLowerCase(),status:q.status}}}:{}),
    };
    const [rows,total,totals,settlements,collections]=await Promise.all([
      db().order.findMany({where,include:{customer:{select:{fullName:true}},
        collections:{include:{allocations:{include:{settlement:{select:{verifiedAt:true}}}}}}},
        ...items(q),orderBy:{placedAt:"desc"}}),
      db().order.count({where}),
      db().order.aggregate({where,_sum:{payable:true,paid:true}}),
      db().codSettlementItem.aggregate({where:{collection:{order:where,status:"VERIFIED"},settlement:{verifiedAt:{not:null}}},
        _sum:{gross:true,deductions:true}}),
      db().codCollection.aggregate({where:{order:where,status:"RECORDED"},_sum:{amount:true}}),
    ]);
    const data=rows.map(order=>{
      const allocated=order.collections.flatMap(c=>c.allocations).filter(i=>i.settlement.verifiedAt);
      const gross=allocated.reduce((s,i)=>s.plus(i.gross),zero()),fees=allocated.reduce((s,i)=>s.plus(i.deductions),zero());
      return {number:order.number,customer:order.customer.fullName,payable:money(order.payable),paid:money(order.paid),paymentStatus:order.paymentStatus,
        fulfillment:order.fulfillment,net:money(gross.minus(fees)),deductions:money(fees),pending:money(order.paid.minus(gross)),
        outstanding:money(["CANCELLED","REJECTED","EXPIRED"].includes(order.status)||order.fulfillment==="RETURNED"?zero():order.payable.minus(order.paid)),
        collectionCount:order.collections.length,unverified:order.collections.filter(c=>c.status==="RECORDED").length};
    });
    const gross=settlements._sum.gross??zero(),fees=settlements._sum.deductions??zero();
    sendData(req,res,{items:data,total,page:q.page,limit:q.limit,summary:{orderValue:money(totals._sum.payable),paid:money(totals._sum.paid),
      pendingSettlement:money((totals._sum.paid??zero()).minus(gross)),deductions:money(fees),received:money(gross.minus(fees)),unverified:money(collections._sum.amount)}});
  });
}
