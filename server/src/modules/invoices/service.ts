import { createHash } from "node:crypto";
import { Prisma, type InvoiceDocumentType, type PrismaClient } from "../../generated/prisma/client";
import { ApiError } from "../../utils/response";
import { amount, calculateTax, taxTreatment } from "../checkout/pricing";
import { defaults as checkoutDefaults } from "../checkout/validation";
import { gstinError } from "../customer-account/validation";
import { transaction, type Tx } from "../orders/inventory";
import { orderByNumber } from "../orders/service";
import { defaults, invoiceSettings, orderTaxLine, orderTaxSnapshot, type InvoiceSettingsValue } from "./validation";

const settingsId="default";
export const invoiceConflict=(message:string)=>new ApiError(409,"INVOICE_REVIEW_REQUIRED",message);
const json=(value:unknown):Prisma.InputJsonValue=>JSON.parse(JSON.stringify(value));
const sum=(values:(string|Prisma.Decimal)[])=>values.reduce<Prisma.Decimal>((total,value)=>total.plus(value),amount());
const two=(value:Prisma.Decimal)=>value.toFixed(2);
const hash=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");

export function financialYear(issuedAt:Date) {
  const date=new Intl.DateTimeFormat("en-GB",{year:"numeric",month:"numeric",timeZone:"Asia/Kolkata"}).formatToParts(issuedAt);
  const year=Number(date.find(part=>part.type==="year")?.value);
  return Number(date.find(part=>part.type==="month")?.value)<4?year-1:year;
}
export function serial(prefix:string,year:number,sequence:number) {
  if(!/^[A-Z0-9]{1,3}$/.test(prefix)||!Number.isInteger(sequence)||sequence<1||sequence>999999) {
    throw invoiceConflict("The invoice serial series is exhausted or invalid.");
  }
  const short=(value:number)=>String(value).slice(-2);
  return `${prefix}/${short(year)}-${short(year+1)}/${String(sequence).padStart(6,"0")}`;
}
export async function readInvoiceSettings(db:Tx) {
  const row=await db.invoiceSettings.findUnique({where:{id:settingsId}});
  return {version:row?.version??0,value:row?invoiceSettings.parse(row.value):defaults};
}
export function saveInvoiceSettings(db:PrismaClient,version:number,value:InvoiceSettingsValue) {
  return transaction(db,async tx=>{
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(28741013)`;
    const current=await readInvoiceSettings(tx);
    if(current.version!==version)throw invoiceConflict("Invoice settings changed. Reload before saving.");
    if((value.prefix!==current.value.prefix||value.start!==current.value.start)&&await tx.invoice.count()) {
      throw invoiceConflict("The prefix and starting sequence are locked after the first invoice.");
    }
    if(value.registration!=="UNREGISTERED"&&(!value.verifiedGstin||gstinError(value.verifiedGstin))) {
      throw invoiceConflict("Enter the seller GSTIN after verifying the actual registration.");
    }
    const row=await tx.invoiceSettings.upsert({
      where:{id:settingsId},create:{id:settingsId,value:json(value)},update:{version:{increment:1},value:json(value)},
    });
    return {version:row.version,value:row.value};
  });
}

type StoredOrder=Awaited<ReturnType<typeof orderByNumber>>;
export function invoiceSnapshot(order:StoredOrder,settings:InvoiceSettingsValue) {
  if(["SHIPPED","OUT_FOR_DELIVERY","DELIVERED","DELIVERY_FAILED","RETURN_TO_ORIGIN","RETURNED"].includes(order.fulfillment)) {
    throw invoiceConflict("This order has already shipped or been handed over. Request billing review for the historical invoice.");
  }
  if(order.status!=="PROCESSING"||order.fulfillment!=="PACKED") throw invoiceConflict("Pack the accepted order before issuing an invoice.");
  const parsed=orderTaxSnapshot.safeParse(order.snapshot);
  if(!parsed.success)throw invoiceConflict("The order is missing a valid seller, billing, or place-of-supply snapshot.");
  const {seller,billing,delivery,placeOfSupply,shipping,summary,extra}=parsed.data;
  const sellerRegistered=settings.registration!=="UNREGISTERED";
  if(seller.gstRegistered!==sellerRegistered||
    (sellerRegistered&&(!seller.gstin||settings.verifiedGstin!==seller.gstin||!settings.signatory))) {
    throw invoiceConflict("Verify the saved seller GSTIN and authorized signatory in Invoice settings.");
  }
  if(sellerRegistered&&settings.eInvoice!=="NOT_REQUIRED")throw invoiceConflict("E-invoice applicability requires manual review before issuance.");
  const buyerGstin=billing.profile?.gstin||null;
  const buyerName=billing.profile?.companyName??billing.contact?.fullName;
  const buyerAddress=billing.profile?.registeredAddress??billing.address;
  if(!buyerName||!buyerAddress||buyerAddress.stateCode!==billing.stateCode||
    (buyerGstin&&gstinError(buyerGstin,billing.stateCode))) {
    throw invoiceConflict("Verify the order billing address and buyer GSTIN.");
  }
  const treatment=taxTreatment({...checkoutDefaults,seller},delivery.stateCode,billing.stateCode,shipping.pickup);
  if(!treatment.kinds||placeOfSupply!==treatment.destination)throw invoiceConflict("Place of supply requires manual review.");
  if(settings.registration==="COMPOSITION"&&treatment.origin!==treatment.destination) {
    throw invoiceConflict("Interstate composition supplies require manual review.");
  }
  const kinds=treatment.kinds;
  const items=order.items.map(item=>{
    const parsed=orderTaxLine.safeParse(item.snapshot);
    if(!parsed.success){
      if(parsed.error.issues.some(issue=>issue.path[0]==="hsn"))throw invoiceConflict("An order line has an invalid saved HSN.");
      throw invoiceConflict("Each order line needs a complete saved tax breakdown.");
    }
    const line=parsed.data;
    const result=calculateTax(amount(line.price.effective).mul(item.quantity),amount(line.price.gstRate),line.price.priceIncludesGst,kinds);
    if(!result.taxable.eq(line.taxable)||!result.gst.eq(line.gst)||!result.total.eq(line.total)||
      hash(result.taxes.map(part=>({...part,value:two(part.value)})))!==hash(line.taxes)) {
      throw invoiceConflict("An order item's tax breakdown does not reconcile.");
    }
    return {...line,quantity:item.quantity};
  });
  const charges=[
    {name:"Delivery",taxable:summary.shipping,gst:summary.shippingTax,taxes:summary.shippingTaxBreakdown},
    {name:"COD handling",taxable:summary.codFee,gst:summary.codFeeTax,taxes:summary.codFeeTaxBreakdown},
  ].filter(charge=>amount(charge.taxable).gt(0)||amount(charge.gst).gt(0));
  for(const charge of charges){
    const rate=sum(charge.taxes.map(part=>part.rate));
    const calculated=calculateTax(amount(charge.taxable),rate,false,kinds);
    if(!calculated.gst.eq(charge.gst)||hash(calculated.taxes.map(part=>({...part,value:two(part.value)})))!==hash(charge.taxes)) {
      throw invoiceConflict("Delivery or COD handling tax requires manual review.");
    }
  }
  const goods=sum(items.map(line=>line.taxable)),goodsTax=sum(items.map(line=>line.gst));
  const subtotal=goods.plus(sum(charges.map(line=>line.taxable)));
  const tax=goodsTax.plus(sum(charges.map(line=>line.gst)));
  const total=subtotal.plus(tax);
  if(!items.length||!goods.eq(summary.taxable)||!goodsTax.eq(summary.productTax)||
    !tax.eq(summary.totalTax)||!total.eq(summary.payable)||!total.eq(order.payable)) {
    throw invoiceConflict("The invoice amounts do not reconcile with the order total.");
  }
  const rated=items.some(item=>amount(item.price.gstRate).gt(0))||
    charges.some(charge=>charge.taxes.some(part=>amount(part.rate).gt(0)));
  let type:InvoiceDocumentType;
  if(settings.registration==="REGULAR"&&rated){
    if(items.some(item=>amount(item.price.gstRate).isZero()))throw invoiceConflict("Mixed taxable and zero-rated goods require manual review.");
    type=buyerGstin?"B2B_TAX":"B2C_TAX";
  }else{
    if(rated||tax.gt(0)||settings.registration==="REGULAR"&&!settings.allowExempt) {
      throw invoiceConflict("Verify the supply classification before issuing a tax-free document.");
    }
    type=sellerRegistered?"BILL_OF_SUPPLY":"COMMERCIAL";
  }
  return {type,placeOfSupply,subtotal:two(subtotal),tax:two(tax),total:two(total),orderNumber:order.number,
    orderPlacedAt:order.placedAt.toISOString(),paymentMethod:order.paymentMethod,seller,buyerName,buyerAddress,buyerGstin,
    delivery,items,charges,extra:settings.showPo?extra:null,signatory:settings.signatory,designation:settings.designation,
    footer:settings.footer,terms:settings.terms,registration:settings.registration,
    showHsn:settings.showHsn,showWords:settings.showWords};
}
export type InvoiceSnapshot=ReturnType<typeof invoiceSnapshot>;

export async function previewInvoice(db:Tx,number:string) {
  const order=await orderByNumber(db,number);
  if(await db.invoice.findUnique({where:{orderId:order.id},select:{id:true}}))throw invoiceConflict("An invoice already exists for this order.");
  const settings=await readInvoiceSettings(db);
  if(!settings.version)throw invoiceConflict("Configure invoice settings before previewing an invoice.");
  const snapshot=invoiceSnapshot(order,settings.value);
  return {snapshot,revision:hash([order.id,settings,snapshot])};
}
export function issueInvoice(db:PrismaClient,number:string,actor:string,revision?:string) {
  return transaction(db,async tx=>{
    await tx.$queryRaw`SELECT id FROM "Order" WHERE number=${number} FOR UPDATE`;
    const order=await orderByNumber(tx,number);
    const existing=await tx.invoice.findUnique({where:{orderId:order.id}});
    if(existing)return existing;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(28741013)`;
    const settings=await readInvoiceSettings(tx);
    if(!settings.version)throw invoiceConflict("Configure invoice settings before issuance.");
    if(!revision&&settings.value.mode!=="DISPATCH")throw invoiceConflict("Issue the invoice before dispatch.");
    const snapshot=invoiceSnapshot(order,settings.value);
    if(revision&&revision!==hash([order.id,settings,snapshot]))throw invoiceConflict("Invoice information changed. Preview it again.");
    const now=new Date(),year=financialYear(now);
    const [counter]=await tx.$queryRaw<{value:number}[]>`
      INSERT INTO "InvoiceSequence" ("financialYear",value) VALUES (${year},${settings.value.start})
      ON CONFLICT ("financialYear") DO UPDATE SET value="InvoiceSequence".value+1 RETURNING value`;
    const {type,subtotal,tax,total,placeOfSupply,buyerName,buyerGstin}=snapshot;
    return tx.invoice.create({data:{
      orderId:order.id,number:serial(settings.value.prefix,year,counter.value),financialYear:year,sequence:counter.value,
      type,issuedAt:now,issuedBy:actor,subtotal,tax,total,placeOfSupply,buyerName,buyerGstin,snapshot:json(snapshot),
      activities:{create:{actor,action:"ISSUED"}},
    }});
  });
}
