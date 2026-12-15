import { Router, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { Prisma, type PrismaClient } from "../../generated/prisma/client";
import { requireAuth, requireCsrf, requireRole, getIdentity } from "../../middleware/auth";
import type { AuthService } from "../auth/service";
import { parse } from "../customer-account/service";
import { ApiError, sendData, sendError } from "../../utils/response";
import { cardProduct } from "../products/service";
import { publicCard } from "../products/presentation";
import { sendOrderImage } from "../products/media";
import { adminOperations } from "./admin-router";
import { exportRows } from "./documents";
import { adjust, balances, stockWrite, transaction } from "./inventory";
import { customerTracking } from "./tracking";
import { lockProduct } from "../products/service";
import { buyAgain, cancelOrder, cancellationProblem, missing, orderByNumber, orderInclude, placeOrder, present } from "./service";

const pageSchema = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1), limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(100).optional(), sort: z.enum(["newest","oldest","name","stock"]).default("newest"),
  status: z.string().max(40).optional(), payment: z.enum(["PENDING","PENDING_COLLECTION","PARTIALLY_PAID","PAID"]).optional(),
  fulfillment:z.string().max(40).optional(), format:z.enum(["csv","xlsx"]).optional(),
  shipments: z.literal("1").optional(),
  brand: z.uuid().optional(), category: z.uuid().optional(), product: z.uuid().optional(), actor: z.uuid().optional(),
  from: z.iso.date().optional(), to: z.iso.date().optional(), reference: z.string().trim().max(100).optional(),
}).strict();
const number = z.string().regex(/^VEY-ORD-\d{4}-\d{6,10}$/);
const plain = (max: number) => z.string().trim().min(1).max(max).regex(/^[^<>\u0000-\u001f]+$/u);
const id = z.uuid();
function period(query: z.output<typeof pageSchema>) {
  return { ...(query.from ? { gte: new Date(query.from + "T00:00:00+05:30") } : {}),
    ...(query.to ? { lt: new Date(new Date(query.to + "T00:00:00+05:30").getTime() + 86400000) } : {}) };
}
function pagination(query: z.output<typeof pageSchema>) { return { skip: (query.page - 1) * query.limit, take: query.limit }; }
function list<T>(items: T[], total: number, query: z.output<typeof pageSchema>) { return { items, total, page: query.page, limit: query.limit }; }

export function ordersRouter(database: PrismaClient | undefined, auth: AuthService) {
  const router = Router();
  const db = () => {
    if (!database) throw new ApiError(503, "ORDERS_UNAVAILABLE", "Orders and inventory are unavailable.");
    return database;
  };
  const customer = (res: Response) => getIdentity(res).user.id;
  const privateData = (_req: Request, res: Response, next: () => void) => { res.setHeader("Cache-Control", "private, no-store"); next(); };
  const limit = rateLimit({ windowMs: 60_000, limit: 75, standardHeaders: "draft-8", legacyHeaders: false,
    handler: (req, res) => sendError(req, res, new ApiError(429, "RATE_LIMITED", "Too many order or inventory requests.")) });
  const guard = (req: Request, res: Response, next: (err?: unknown) => void) => {
    const expected = req.get("X-VEYON-Account");
    if (expected && expected !== customer(res)) return next(new ApiError(409, "ACCOUNT_CHANGED", "The signed-in account changed."));
    if (req.method === "GET" || req.method === "HEAD") return next();
    return requireCsrf(req, res, next);
  };
  router.use("/orders", privateData, limit, requireAuth(auth), requireRole("CUSTOMER","BUSINESS_CUSTOMER"), guard);
  router.use(["/admin/orders","/admin/inventory","/admin/payments"], privateData, limit, requireAuth(auth), requireRole("SUPER_ADMIN"), guard);
  adminOperations(router,db);
  router.post("/orders", async (req,res) => {
    const input = parse(z.object({ checkoutId: id, revision: z.string().regex(/^[a-f0-9]{64}$/), key: id }).strict(), req.body);
    sendData(req, res.status(201), await placeOrder(db(), customer(res), input));
  });
  async function orderList(req: Request, res: Response, customerId?: string, download = false) {
    const q = parse(pageSchema, req.query);
    const statuses = ["PENDING_PAYMENT","PLACED","CONFIRMED","PROCESSING","COMPLETED","REJECTED","CANCELLED","EXPIRED"] as const;
    const status = q.status ? parse(z.enum(statuses), q.status) : undefined;
    const where: Prisma.OrderWhereInput = {
      customerId, status, paymentStatus: q.payment, placedAt: period(q),
      ...(!customerId && q.shipments ? { operations: { path: ["shipment", "method"], string_contains: "" } } : {}),
      fulfillment:q.fulfillment?parse(z.enum(["UNFULFILLED","ALLOCATED","PACKING","PACKED","SHIPPED","OUT_FOR_DELIVERY","DELIVERED","DELIVERY_FAILED","RETURN_TO_ORIGIN","RETURNED","CANCELLED"]),q.fulfillment):undefined,
      ...(q.search ? { OR: [{ number: { contains: q.search, mode: "insensitive" } },
        ...(!customerId ? [
          { customer: { OR:[{fullName:{contains:q.search,mode:"insensitive" as const}},{email:{contains:q.search,mode:"insensitive" as const}}] } },
          ...[["delivery","mobile"],["billing","profile","companyName"],["billing","profile","gstin"],["extra","purchaseOrder"]].map(path=>({snapshot:{path,string_contains:q.search}})),
          ...["tracking","consignment","carrier"].map(key=>({operations:{path:["shipment",key],string_contains:q.search}})),
          ...(q.search.startsWith("VEY-SHP-") ? [{number:{equals:q.search.replace("VEY-SHP-","VEY-ORD-")}}] : []),
          {items:{some:{OR:["name","sku","mpn"].map(key=>({snapshot:{path:[key],string_contains:q.search}}))}}},
        ] : [])] } : {}),
    };
    const [rows, count] = await Promise.all([
      db().order.findMany({ where, include: { ...orderInclude, customer: { select: { fullName: true } } },
        orderBy: [{ placedAt: q.sort === "oldest" ? "asc" : "desc" }, { id: "asc" }], ...(download?{take:1000,skip:0}:pagination(q)) }),
      db().order.count({ where }),
    ]);
    if(download){
      await exportRows(res,"orders",q.format,["Order","Placed","Customer","Company","Purchase type","Items","Amount","Tax","Shipping","Payment","Payment status","Status","Fulfillment","City","State"],
        rows.map(r=>{
          const snap=r.snapshot as {delivery?:{city?:string;stateCode?:string};billing?:{profile?:{companyName?:string}};summary?:{totalTax?:string;shipping?:string}};
          return [r.number,r.placedAt.toISOString(),r.customer.fullName,snap.billing?.profile?.companyName??"",r.purchaseType,String(r.items.length),r.payable.toFixed(2),
            snap.summary?.totalTax??"",snap.summary?.shipping??"",r.paymentMethod,r.paymentStatus,r.status,r.fulfillment,snap.delivery?.city??"",snap.delivery?.stateCode??""];
        }));
      return;
    }
    sendData(req, res, list(rows.map(({ customer, ...row }) => ({
      ...present(row, !customerId), ...(!customerId ? { customerName: customer.fullName } : {}),
    })), count, q));
  }
  router.get("/orders", (req,res) => orderList(req,res,customer(res)));
  router.get("/orders/:orderNumber", async (req,res) => sendData(req,res,present(await orderByNumber(db(),parse(number,req.params.orderNumber),customer(res)))));
  router.get("/orders/:orderNumber/timeline", async (req,res) =>
    sendData(req,res,present(await orderByNumber(db(),parse(number,req.params.orderNumber),customer(res))).history));
  router.get("/orders/:orderNumber/tracking", async (req,res) =>
    sendData(req,res,await customerTracking(db(),parse(number,req.params.orderNumber),customer(res))));
  router.get("/orders/:orderNumber/cancellation-eligibility", async (req,res) => {
    const reason = cancellationProblem(await orderByNumber(db(),parse(number,req.params.orderNumber),customer(res)));
    sendData(req,res,{ eligible: !reason, reason });
  });
  router.post("/orders/:orderNumber/cancel", async (req,res) => {
    const { reason } = parse(z.object({ reason: plain(250) }).strict(),req.body);
    sendData(req,res,await cancelOrder(db(),parse(number,req.params.orderNumber),customer(res),reason));
  });
  router.post("/orders/:orderNumber/buy-again", async (req,res) =>
    sendData(req,res,await buyAgain(db(),parse(number,req.params.orderNumber),customer(res))));
  router.get("/admin/orders", (req,res) => orderList(req,res));
  router.get("/admin/orders/export", (req,res) => orderList(req,res,undefined,true));

  async function inventorySummary() {
    const database = db();
    const low = { trackStock: true, quantity: { lte: database.product.fields.lowStock } };
    const [units, lowStock, outOfStock, activeReservations] = await Promise.all([
      database.product.groupBy({ by:["unit"], where:{trackStock:true}, _sum:{quantity:true,reserved:true,allocated:true,backordered:true}, _count:{_all:true} }),
      database.product.count({ where: low }),
      database.product.count({ where:{trackStock:true,allowBackorder:false,quantity:{lt:database.product.fields.minOrder}} }),
      database.orderItem.count({ where:{holdStatus:"ACTIVE"} }),
    ]);
    return { units: units.map(({ unit,_sum,_count }) => ({ unit, products:_count._all, ...balances({
      quantity:_sum.quantity ?? 0, reserved:_sum.reserved ?? 0, allocated:_sum.allocated ?? 0, backordered:_sum.backordered ?? 0,
    }) })), lowStock, outOfStock, activeReservations };
  }
  router.get("/admin/orders/summary", async (req,res) => {
    const dbClient = db();
    const today = new Intl.DateTimeFormat("sv-SE", { timeZone:"Asia/Kolkata",dateStyle:"short" }).format(new Date());
    const [counts, placedToday, inventory] = await Promise.all([
      dbClient.order.groupBy({ by:["status"], _sum:{payable:true,paid:true},_count:{_all:true} }),
      dbClient.order.count({where:{placedAt:{gte:new Date(today+"T00:00:00+05:30")}}}),
      inventorySummary(),
    ]);
    const sum = (key: "payable" | "paid", statuses?: string[]) => counts.filter(row => !statuses || statuses.includes(row.status))
      .reduce((total, row) => total.plus(row._sum[key] ?? 0), new Prisma.Decimal(0));
    const active = ["PLACED","PENDING_PAYMENT","CONFIRMED","PROCESSING","COMPLETED"];
    sendData(req,res,{ counts: counts.map(row => ({ status:row.status,count:row._count._all })), placedToday,
      orderValue:sum("payable",active).toFixed(2), collected:sum("paid").toFixed(2),
      outstanding:sum("payable",active).minus(sum("paid",active)).toFixed(2), cancelledValue:sum("payable",["CANCELLED","REJECTED","EXPIRED"]).toFixed(2), inventory });
  });
  router.get("/admin/orders/:orderNumber",async (req,res) => sendData(req,res,present(await orderByNumber(db(),parse(number,req.params.orderNumber)),true)));
  for (const admin of [false,true]) router.get((admin ? "/admin/orders" : "/orders") + "/:orderNumber/images/:itemId/:index", async (req,res) => {
    const row = await orderByNumber(db(),parse(number,req.params.orderNumber),admin?undefined:customer(res));
    const item = row.items.find(item => item.id === parse(id,req.params.itemId));
    const index = parse(z.coerce.number().int().min(0).max(20),req.params.index);
    const path = (item?.snapshot as { imagePaths?: string[] } | undefined)?.imagePaths?.[index];
    if (!path) throw missing();
    await sendOrderImage(path,res);
  });

  async function inventoryList(req: Request,res: Response, lowOnly = false) {
    const q = parse(pageSchema,req.query);
    const database = db();
    const where: Prisma.ProductWhereInput = {
      brandId:q.brand, subcategory:q.category?{categoryId:q.category}:undefined,
      ...(q.search ? { OR: ["name","sku","mpn"].map(key => ({[key]:{contains:q.search,mode:"insensitive"}})) } : {}),
      ...(lowOnly || q.status ? {trackStock:true} : {}),
      ...(q.status === "OUT" ? {allowBackorder:false,quantity:{lt:database.product.fields.minOrder}} : lowOnly || q.status === "LOW" ? {quantity:{lte:database.product.fields.lowStock}} : {}),
      ...(q.status === "BACKORDER" ? {allowBackorder:true} : {}),
    };
    const orderBy: Prisma.ProductOrderByWithRelationInput = q.sort === "stock" ? {quantity:"asc"} : q.sort === "name" ? {name:"asc"} : {updatedAt:"desc"};
    const [rows,count] = await Promise.all([
      database.product.findMany({where,include:{...cardProduct,inventoryMovements:{
        take:1,orderBy:{createdAt:"desc"},select:{createdAt:true},
      }},orderBy:[orderBy,{id:"asc"}],...pagination(q)}),
      database.product.count({where}),
    ]);
    sendData(req,res,list(rows.map(row => ({
      ...publicCard(row,new Date()), ...balances(row), lowStock:row.lowStock, trackStock:row.trackStock, allowBackorder:row.allowBackorder, updatedAt:row.updatedAt,
      lastMovement:row.inventoryMovements[0]?.createdAt ?? null,
    })),count,q));
  }
  router.get("/admin/inventory", (req,res) => inventoryList(req,res));
  router.get("/admin/inventory/summary",async (req,res) => sendData(req,res,await inventorySummary()));
  router.get("/admin/inventory/low-stock",(req,res) => inventoryList(req,res,true));
  router.get("/admin/inventory/reservations",async (req,res) => {
    const q = parse(pageSchema,req.query);
    const where: Prisma.OrderItemWhereInput = { holdStatus:q.status ?? {not:null}, productId:q.product };
    const [rows,count] = await Promise.all([
      db().orderItem.findMany({where,include:{order:{select:{number:true,placedAt:true}}},orderBy:[{order:{placedAt:"desc"}},{id:"asc"}],...pagination(q)}),
      db().orderItem.count({where}),
    ]);
    sendData(req,res,list(rows.map(({snapshot,...row}) => ({...row, product: snapshot as { name?:string;sku?:string }})),count,q));
  });
  router.get("/admin/inventory/movements",async (req,res) => {
    const q = parse(pageSchema,req.query);
    const where: Prisma.InventoryMovementWhereInput = {productId:q.product,type:q.status,actor:q.actor,createdAt:period(q),
      reference:q.reference?{contains:q.reference,mode:"insensitive"}:undefined};
    const [rows,count] = await Promise.all([
      db().inventoryMovement.findMany({where,include:{product:{select:{name:true,sku:true}}},orderBy:[{createdAt:"desc"},{id:"asc"}],...pagination(q)}),
      db().inventoryMovement.count({where}),
    ]);
    sendData(req,res,list(rows,count,q));
  });
  router.get("/admin/inventory/:productId",async (req,res) => {
    const p = await db().product.findUnique({where:{id:parse(id,req.params.productId)},include:cardProduct});
    if (!p) throw new ApiError(404,"PRODUCT_NOT_FOUND","Product not found.");
    sendData(req,res,{...publicCard(p,new Date()),...balances(p),trackStock:p.trackStock,allowBackorder:p.allowBackorder,lowStock:p.lowStock});
  });
  router.post("/admin/inventory/:productId/adjustments",async (req,res) => {
    const input = parse(z.object({type:z.enum(["ADD","REMOVE","CORRECT","THRESHOLD"]),quantity:z.number().int().min(0).max(100000000),
      reason:plain(250),reference:plain(100).optional(),remarks:plain(500).optional()}).strict()
      .refine(x => x.quantity > 0 || x.type === "CORRECT" || x.type === "THRESHOLD","Enter a positive movement quantity."),req.body);
    sendData(req,res,balances(await adjust(db(),parse(id,req.params.productId),customer(res),input)));
  });
  router.patch("/admin/inventory/:productId/settings",async (req,res) => {
    const {reason,...input} = parse(z.object({trackStock:z.boolean().optional(),allowBackorder:z.boolean().optional(),reason:plain(250)}).strict(),req.body);
    const productId = parse(id,req.params.productId);
    const actor = customer(res);
    const updated = await transaction(db(),async tx => {
      const p = await lockProduct(tx,productId);
      if (input.trackStock === false && (p.reserved || p.allocated || p.backordered)) throw new ApiError(409,"STOCK_COMMITTED","Stock tracking must remain enabled for committed order units.");
      return stockWrite(tx,productId,input,{type:"STOCK_ADJUSTMENT",quantity:0,reason,actor});
    });
    sendData(req,res,balances(updated));
  });
  return router;
}
