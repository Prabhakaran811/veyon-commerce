import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { Prisma, type PrismaClient, type Order, type OrderStatus, type OrderFulfillment } from "../../generated/prisma/client";
import { ApiError } from "../../utils/response";
import { env } from "../../config/env";
import { lockedProducts, stockWrite, transaction, type Tx } from "./inventory";

export const money = z.string().regex(/^\d{1,16}(?:\.\d{1,2})?$/);
export const plain = z.string().trim().min(1).max(500).refine(value => !/[<>\u0000-\u001f]/.test(value));
const optional = plain.optional();
const instant = z.iso.datetime({ offset: true }).refine(v => new Date(v).getTime() <= Date.now() + 60000, "Use an actual time.");
const packageCount = z.number().int().min(1).max(1000);
const reason = z.object({ reason: plain, remarks: optional }).strict();
const trackingStages = ["PICKED_UP", "IN_TRANSIT", "REACHED_DESTINATION", "RETURN_IN_TRANSIT"] as const;
export const actions = {
  confirm: z.object({remarks:optional}).strict(),
  reject: reason,
  process: z.object({ expectedDispatch: z.iso.date().optional(), remarks: optional }).strict(),
  "start-packing": z.object({remarks:optional}).strict(),
  "complete-packing": z.object({count:packageCount,weight:money,dimensions:plain,preparedBy:plain,checkedBy:plain,remarks:optional}).strict(),
  ship: z.object({method:z.enum(["COURIER","TRANSPORT","OWN_VEHICLE","DIRECT","PICKUP"]),carrier:optional,tracking:optional,consignment:optional,
    date:instant,expected:z.iso.date().optional(),count:packageCount,weight:money,remarks:optional,pickupHours:optional,pickupInstructions:optional}).strict()
    .refine(x => !["COURIER","TRANSPORT"].includes(x.method) || Boolean(x.carrier && (x.tracking || x.consignment)), "Carrier and tracking or consignment are required."),
  "out-for-delivery": z.object({remarks:optional}).strict(),
  "tracking-event": z.object({
    stage: z.enum(trackingStages), date: instant, location: optional, city: optional, state: optional,
    reference: optional, description: plain, remarks: optional,
    source: z.enum(["MANUAL", "COURIER_WEBSITE"]),
  }).strict(),
  deliver: z.object({date:instant,recipient:optional,reference:optional,remarks:optional}).strict(),
  cancel: reason,
  complete: z.object({}).strict(),
  "delivery-failed": reason.extend({date:instant}),
  "retry-delivery": z.object({date:z.iso.date(),remarks:optional}).strict(),
  "return-to-origin": reason,
  "return-received": z.object({date:instant,remarks:optional}).strict(),
  "inspect-return": z.object({items:z.array(z.object({id:z.uuid(),sellable:z.number().int().min(0),damaged:z.number().int().min(0),pending:z.number().int().min(0)}).strict()).min(1).max(100),remarks:optional}).strict(),
  notes: z.object({text:plain,customerVisible:z.boolean()}).strict(),
};
type Action = keyof typeof actions;
type Payload = Record<string, unknown>;
const bad = (message:string) => new ApiError(409,"ORDER_OPERATION_CONFLICT",message);
const missing = () => new ApiError(404,"ORDER_NOT_FOUND","Order not found.");
const decimal = (v:string|number|Prisma.Decimal=0) => new Prisma.Decimal(v);
const secondReviewer = (recorded:string,actor:string) => {
  if(process.env.COD_REQUIRE_SECOND_REVIEWER==="1" && recorded===actor)throw bad("A second Super Admin must verify this record.");
};
const json = (v:unknown):Prisma.InputJsonValue => JSON.parse(JSON.stringify(v));
const terminal = (status:OrderStatus) => ["CANCELLED","REJECTED","EXPIRED","COMPLETED"].includes(status);
const beforeShipment = (f:OrderFulfillment) => ["UNFULFILLED","ALLOCATED","PACKING","PACKED"].includes(f);
export function availableActions(row:Pick<Order,"status"|"fulfillment"|"paid"|"paymentMethod"|"operations">) {
  const s = row.status, f = row.fulfillment;
  const available: Action[] = ["notes"];
  const shipment = (row.operations as Payload).shipment as Payload | undefined;
  if (shipment && shipment.method !== "PICKUP" && f !== "CANCELLED") available.push("tracking-event");
  if (terminal(s)) return available;
  if (beforeShipment(f) && row.paid.isZero()) available.push("cancel");
  if (row.paymentMethod !== "COD") return available;
  if (s === "PLACED" && f === "ALLOCATED") available.push("confirm","reject");
  if (s === "CONFIRMED" && f === "ALLOCATED") available.push("process");
  if (s === "PROCESSING") {
    if (f === "ALLOCATED") available.push("start-packing");
    if (f === "PACKING") available.push("complete-packing");
    if (f === "PACKED") available.push(((row.operations as Payload).shipment as Payload | undefined)?.method === "PICKUP" ? "deliver" : "ship");
    if (f === "SHIPPED") available.push("out-for-delivery");
    if (["SHIPPED","OUT_FOR_DELIVERY"].includes(f)) available.push("deliver","delivery-failed");
    if (f === "DELIVERY_FAILED") available.push("retry-delivery","return-to-origin");
    const ops = row.operations as Payload;
    if (f === "RETURN_TO_ORIGIN") available.push(ops.returnReceipt ? "inspect-return" : "return-received");
    if (f === "DELIVERED" && row.paid.gt(0)) available.push("complete");
  }
  return available;
}
async function lockOrder(tx:Tx,number:string) {
  const rows=await tx.$queryRaw<{id:string}[]>`SELECT id FROM "Order" WHERE number=${number} FOR UPDATE`;
  if(!rows.length)throw missing();
  return tx.order.findUniqueOrThrow({where:{id:rows[0].id},include:{items:{orderBy:{productId:"asc"}}}});
}
const event = (orderId:string,previous:OrderStatus,status:OrderStatus,reason:string,actor:string,customerVisible=true) =>
  ({orderId,previous,status,reason,actor,actorType:"ADMIN",customerVisible});
async function finish(tx:Tx,order:Order,actor:string,strict=false) {
  if (order.status==="COMPLETED") return;
  if(order.status!=="PROCESSING"||order.fulfillment!=="DELIVERED"||order.paymentStatus!=="PAID"||!order.paid.eq(order.payable)) {
    if(strict)throw bad("Completion requires delivery and full verified payment.");
    return;
  }
  await tx.order.update({where:{id:order.id},data:{status:"COMPLETED",completedAt:new Date()}});
  await tx.orderEvent.create({data:event(order.id,order.status,"COMPLETED","Order completed.",actor)});
}

export function adminAction(db:PrismaClient,number:string,actor:string,key:string,action:Action,payload:Payload) {
  return transaction(db,async tx=>{
    const row=await lockOrder(tx,number);
    const fingerprint=createHash("sha256").update(JSON.stringify([action,payload])).digest("hex");
    const prior=await tx.orderAdminAction.findUnique({where:{orderId_key:{orderId:row.id,key}}});
    if(prior){if(prior.fingerprint!==fingerprint)throw bad("This request key was used for another action.");return {number};}
    if(!availableActions(row).includes(action))throw bad("This action is unavailable for the current order state.");
    let status=row.status, fulfillment=row.fulfillment;
    const ops={...(row.operations as Payload)};
    const now=new Date();
    const note=(msg:string,visible=true)=>tx.orderEvent.create({data:event(row.id,row.status,status,msg,actor,visible)});
    if (action === "tracking-event") {
      const tracking = actions["tracking-event"].parse(payload);
      const shipment = ops.shipment as Payload;
      const occurredAt = new Date(tracking.date);
      const dispatchAt = new Date(String(shipment.date));
      if (occurredAt < dispatchAt) throw bad("Tracking time cannot precede dispatch.");
      const deliveryAt = (ops.delivery as Payload | undefined)?.date;
      const returnedAt = (ops.returnReceipt as Payload | undefined)?.date;
      const returnAt = (ops.returnInitiated as Payload | undefined)?.at;
      const returning = tracking.stage === "RETURN_IN_TRANSIT";
      if (returning && (!returnAt || occurredAt < new Date(String(returnAt)) ||
        (returnedAt && occurredAt > new Date(String(returnedAt))))) {
        throw bad("Return movement must occur within the return shipment window.");
      }
      if (!returning && ((deliveryAt && occurredAt > new Date(String(deliveryAt))) ||
        (returnAt && occurredAt > new Date(String(returnAt))))) {
        throw bad("Outbound movement must occur before delivery or return.");
      }
    }
    if(action==="confirm"){
      if(row.items.some(x=>x.held!==x.quantity||x.holdStatus!=="CONVERTED")||row.paymentStatus!=="PENDING_COLLECTION")throw bad("Confirm only a fully allocated COD order.");
      status="CONFIRMED";ops.confirmation={at:now,actor};
    }
    if(action==="process"){status="PROCESSING";ops.processing={...payload,at:now,actor};}
    if(action==="start-packing")fulfillment="PACKING";
    if(action==="complete-packing"){
      if(decimal(String(payload.weight)).lte(0))throw bad("Package weight must be greater than zero.");
      fulfillment="PACKED";ops.packing={...payload,at:now};
    }
    async function dispatch(){
      if(row.items.some(x=>x.holdStatus!=="CONVERTED"||x.held!==x.quantity))throw bad("The order is not fully allocated.");
      await lockedProducts(tx,row.items.map(x=>x.productId));
      for(const item of row.items) await stockWrite(tx,item.productId,{allocated:{decrement:item.held}},
        {type:"SHIPMENT",quantity:item.held,orderId:row.id,reference:number,reason:"Physical dispatch or pickup handover",actor});
    }
    const pickupHandover=action==="deliver"&&(ops.shipment as Payload | undefined)?.method==="PICKUP";
    if(action==="ship"||pickupHandover){
      if(env.NODE_ENV==="production"||await tx.invoiceSettings.count()){
        const invoice=await tx.invoice.findUnique({where:{orderId:row.id},select:{pdfStatus:true}});
        if(invoice?.pdfStatus!=="READY")throw bad("Issue and store the order invoice before dispatch or pickup handover.");
      }
    }
    if(action==="ship"){
      if(decimal(String(payload.weight)).lte(0))throw bad("Shipment weight must be greater than zero.");
      const shipping = (row.snapshot as {shipping?:{pickup?:boolean}}).shipping;
      if (typeof shipping?.pickup === "boolean" && shipping.pickup !== (payload.method === "PICKUP")) {
        throw bad("Use the delivery or pickup option selected at checkout.");
      }
      if(payload.method!=="PICKUP")await dispatch();
      ops.shipment=payload;fulfillment=payload.method==="PICKUP"?"PACKED":"SHIPPED";
    }
    if(action==="out-for-delivery"){if((ops.shipment as Payload)?.method==="PICKUP")throw bad("Record pickup handover via delivery.");fulfillment="OUT_FOR_DELIVERY";}
    if(action==="deliver"){
      if((ops.shipment as Payload)?.method==="PICKUP")await dispatch();
      fulfillment="DELIVERED";ops.delivery=payload;
    }
    if(action==="delivery-failed"){
      if((ops.shipment as Payload)?.method==="PICKUP")throw bad("Pickup has not been handed over.");
      fulfillment="DELIVERY_FAILED";ops.failures=[...(Array.isArray(ops.failures)?ops.failures:[]),{...payload,actor}];
    }
    if(action==="retry-delivery"){fulfillment="OUT_FOR_DELIVERY";ops.retry=payload;}
    if(action==="return-to-origin"){fulfillment="RETURN_TO_ORIGIN";ops.returnInitiated={...payload,at:now};}
    if(action==="return-received")ops.returnReceipt=payload;
    if(action==="inspect-return"){
      const items=actions["inspect-return"].parse(payload).items;
      if(items.length!==row.items.length||new Set(items.map(x=>x.id)).size!==items.length)throw bad("Inspect each order item once.");
      await lockedProducts(tx,row.items.map(x=>x.productId));
      for(const inspected of items){
        const item=row.items.find(x=>x.id===inspected.id);
        if(!item||inspected.sellable+inspected.damaged+inspected.pending!==item.quantity)throw bad("Inspection quantities must add up to the shipped quantity.");
        if(inspected.sellable)await stockWrite(tx,item.productId,{quantity:{increment:inspected.sellable}},
          {type:"RETURN",quantity:inspected.sellable,orderId:row.id,reference:number,reason:"Inspected sellable return",actor});
      }
      fulfillment="RETURNED";ops.inspection={...payload,at:now};
    }
    if(action==="cancel"||action==="reject"){
      if(await tx.invoice.findUnique({where:{orderId:row.id},select:{id:true}}))throw bad("An issued invoice requires a correction review before closing this order.");
      if(await tx.codCollection.count({where:{orderId:row.id,status:{in:["RECORDED","VERIFIED"]}}}))throw bad("Resolve payment collections before closing this order.");
      await lockedProducts(tx,row.items.map(x=>x.productId));
      for(const item of row.items){
        if(!["ACTIVE","CONVERTED"].includes(item.holdStatus??""))continue;
        const reserved=item.holdStatus==="ACTIVE";
        await stockWrite(tx,item.productId,{quantity:{increment:item.held},backordered:{decrement:item.backordered},
          ...(reserved?{reserved:{decrement:item.held}}:{allocated:{decrement:item.held}})},
          {type:reserved?"RESERVATION_RELEASE":"ALLOCATION_RELEASE",quantity:item.held,orderId:row.id,reference:number,reason:String(payload.reason),actor});
        await tx.orderItem.update({where:{id:item.id},data:{holdStatus:"RELEASED",releasedAt:now}});
      }
      status=action==="reject"?"REJECTED":"CANCELLED";fulfillment="CANCELLED";
    }
    if(action==="complete")await finish(tx,row,actor,true);
    else if(action==="notes")await note(String(payload.text),payload.customerVisible===true);
    else if (action !== "tracking-event") {
      const saved=await tx.order.update({where:{id:row.id},data:{status,fulfillment,operations:json(ops),
        ...(fulfillment==="CANCELLED"?{closedAt:now}:{})}});
      await note(action==="cancel"||action==="reject"?String(payload.reason):({
        confirm:"Order confirmed.",process:"Order processing started.","start-packing":"Packing started.","complete-packing":"Products packed.",
        ship:payload.method==="PICKUP"?"Ready for pickup.":"Order shipped.","out-for-delivery":"Out for delivery.",deliver:"Order delivered.",
        "delivery-failed":"Delivery attempt failed.","retry-delivery":"A new delivery attempt was scheduled.","return-to-origin":"Returning to seller.",
        "return-received":"Return received by seller.","inspect-return":"Returned products inspected.",
      } as Partial<Record<Action,string>>)[action]??"Order updated.");
      if(action==="deliver")await finish(tx,saved,actor);
    }
    await tx.orderAdminAction.create({data:{orderId:row.id,key,action,actor,fingerprint,payload:json(payload)}});
    return {number};
  });
}

export const collectionInput=z.object({amount:money,date:instant,method:z.enum(["COURIER","EMPLOYEE","DIRECT","PICKUP","OTHER"]),provider:plain,
  reference:plain,courierReference:optional,remarks:optional}).strict();
export function recordCollection(db:PrismaClient,number:string,actor:string,input:z.output<typeof collectionInput>){
  return transaction(db,async tx=>{
    const row=await lockOrder(tx,number);
    const provider=input.provider.trim().toLowerCase(),reference=input.reference.trim().toUpperCase();
    const earlier=await tx.codCollection.findUnique({where:{provider_reference:{provider,reference}}});
    if(earlier){
      if(earlier.orderId!==row.id||JSON.stringify(collectionInput.parse(earlier.details))!==JSON.stringify(input))throw bad("This collection reference already exists.");
      return earlier;
    }
    if(row.paymentMethod!=="COD"||row.fulfillment!=="DELIVERED"||terminal(row.status))throw bad("Record COD collection after delivery or handover.");
    const pending=await tx.codCollection.aggregate({where:{orderId:row.id,status:{in:["RECORDED","VERIFIED"]}},_sum:{amount:true}});
    const amount=decimal(input.amount);
    if(amount.lte(0)||amount.plus(pending._sum.amount??0).gt(row.payable))throw bad("Collection amount exceeds the remaining collectible balance or is zero.");
    const recorded=await tx.codCollection.create({data:{orderId:row.id,amount,provider,reference,recordedBy:actor,details:json(input)}});
    await tx.orderEvent.create({data:event(row.id,row.status,row.status,"COD collection recorded and awaiting verification.",actor)});
    return recorded;
  });
}
export function resolveCollection(db:PrismaClient,id:string,actor:string,decision:"verify"|"reject"|"reverse",reason:string) {
  return transaction(db,async tx=>{
    const initial=await tx.codCollection.findUnique({where:{id},include:{order:{select:{number:true}}}});
    if(!initial)throw missing();
    const order=await lockOrder(tx,initial.order.number);
    const row=await tx.codCollection.findUniqueOrThrow({where:{id}});
    const status=decision==="verify"?"VERIFIED":decision==="reject"?"REJECTED":"REVERSED";
    if(row.status===status)return row;
    if((decision==="reverse"?row.status!=="VERIFIED":row.status!=="RECORDED"))throw bad("Collection is no longer eligible for this action.");
    if(decision==="verify")secondReviewer(row.recordedBy,actor);
    if(decision==="reverse"&&await tx.codSettlementItem.count({where:{collectionId:id}}))throw bad("Settled collections require manual reconciliation.");
    const saved=await tx.codCollection.update({where:{id},data:{status,resolvedBy:actor,resolvedAt:new Date(),resolution:reason}});
    const balance=await tx.codCollection.aggregate({where:{orderId:order.id,status:"VERIFIED"},_sum:{amount:true}});
    const paid=balance._sum.amount??decimal();
    if(paid.gt(order.payable))throw bad("Verified collections exceed the order total.");
    const changed=await tx.order.update({where:{id:order.id},data:{paid,paymentStatus:paid.eq(order.payable)?"PAID":paid.gt(0)?"PARTIALLY_PAID":"PENDING_COLLECTION",
      ...(decision==="reverse"&&order.status==="COMPLETED"?{status:"PROCESSING",completedAt:null}:{})}});
    await tx.orderEvent.create({data:event(order.id,order.status,changed.status,decision==="verify"?"COD collection verified.":"COD collection adjusted after review.",actor)});
    await tx.orderAdminAction.create({data:{orderId:order.id,key:randomUUID(),action:"collection-"+decision,fingerprint:id,actor,
      payload:json({collectionId:id,from:row.status,to:status,amount:row.amount.toFixed(2),reason})}});
    await finish(tx,changed,actor);
    return saved;
  });
}
export const settlementInput=z.object({key:z.uuid(),provider:plain,reference:plain,date:instant,bankReference:optional,remarks:optional,
  items:z.array(z.object({id:z.uuid(),gross:money,deductions:money}).strict()).min(1).max(100)}).strict();
export function recordSettlement(db:PrismaClient,actor:string,input:z.output<typeof settlementInput>){
  return transaction(db,async tx=>{
    const ids=input.items.map(i=>i.id);
    if(new Set(ids).size!==ids.length)throw bad("Each collection may appear once.");
    const located=await tx.codCollection.findMany({where:{id:{in:ids}},include:{order:{select:{number:true}}}});
    for(const number of [...new Set(located.map(x=>x.order.number))].sort())await lockOrder(tx,number);
    const prior=await tx.codSettlement.findUnique({where:{id:input.key}});
    if(prior){if(JSON.stringify(settlementInput.parse(prior.details))!==JSON.stringify(input))throw bad("This settlement key was already used.");return prior;}
    const provider=input.provider.toLowerCase(),reference=input.reference.toUpperCase();
    if(await tx.codSettlement.count({where:{provider,reference}}))throw bad("This settlement reference already exists.");
    let gross=decimal(), deductions=decimal();
    for(const item of input.items){
      const row=await tx.codCollection.findUnique({where:{id:item.id}});
      const used=await tx.codSettlementItem.aggregate({where:{collectionId:item.id},_sum:{gross:true}});
      const amount=decimal(item.gross),fee=decimal(item.deductions);
      if(!row||row.status!=="VERIFIED"||row.provider!==provider||amount.lte(0)||fee.gt(amount)||amount.plus(used._sum.gross??0).gt(row.amount))throw bad("Settlement exceeds eligible verified collections or has incompatible provider or deductions.");
      gross=gross.plus(amount);deductions=deductions.plus(fee);
    }
    return tx.codSettlement.create({data:{id:input.key,provider,reference,gross,deductions,net:gross.minus(deductions),recordedBy:actor,details:json(input),
      items:{createMany:{data:input.items.map(item=>({collectionId:item.id,gross:item.gross,deductions:item.deductions}))}}}});
  });
}
export function verifySettlement(db:PrismaClient,id:string,actor:string) {
  return transaction(db,async tx=>{
    await tx.$queryRaw`SELECT id FROM "CodSettlement" WHERE id=${id}::uuid FOR UPDATE`;
    const row=await tx.codSettlement.findUnique({where:{id}});
    if(!row)throw missing();
    if(!row.verifiedAt)secondReviewer(row.recordedBy,actor);
    return row.verifiedAt?row:tx.codSettlement.update({where:{id},data:{verifiedBy:actor,verifiedAt:new Date()}});
  });
}
