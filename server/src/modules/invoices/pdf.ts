import PDFDocument from "pdfkit";
import type { Invoice } from "../../generated/prisma/client";
import type { InvoiceSnapshot } from "./service";
import { amount } from "../checkout/pricing";

export const titles={
  B2B_TAX:"Tax Invoice",B2C_TAX:"Tax Invoice",BILL_OF_SUPPLY:"Bill of Supply",COMMERCIAL:"Commercial Invoice",
};
const small=["zero","one","two","three","four","five","six","seven","eight","nine","ten","eleven","twelve","thirteen","fourteen","fifteen","sixteen","seventeen","eighteen","nineteen"];
const tens=["","","twenty","thirty","forty","fifty","sixty","seventy","eighty","ninety"];
const periods=[
  [100000000000n,"lakh crore"],[1000000000n,"arab"],[10000000n,"crore"],
  [100000n,"lakh"],[1000n,"thousand"],[100n,"hundred"],
] as const;
function words(value:bigint):string {
  for(const [scale,label] of periods)if(value>=scale) {
    const rest=value%scale;
    return words(value/scale)+" "+label+(rest?" "+words(rest):"");
  }
  const number=Number(value);
  return number<20?small[number]:tens[Math.floor(number/10)]+(number%10?"-"+small[number%10]:"");
}
export function amountInWords(value:string) {
  const [rupees,paise="00"]=value.split(".");
  return "Indian rupees "+words(BigInt(rupees))+(Number(paise)?" and "+words(BigInt(paise))+" paise":"")+" only";
}

type Document = {number?:string;issuedAt?:Date;snapshot:InvoiceSnapshot};
export function renderInvoice({number,issuedAt,snapshot}:Document) {
  const title=titles[snapshot.type];
  const stableDate=issuedAt??new Date(snapshot.orderPlacedAt);
  const doc=new PDFDocument({size:"A4",margin:42,bufferPages:true,info:{Title:number?title+" "+number:"Invoice preview",CreationDate:stableDate}});
  const chunks:Buffer[]=[];
  const output=new Promise<Buffer>((resolve,reject)=>{
    doc.on("data",chunk=>chunks.push(chunk));doc.on("end",()=>resolve(Buffer.concat(chunks)));doc.on("error",reject);
  });
  const taxed=snapshot.type==="B2B_TAX"||snapshot.type==="B2C_TAX";
  const address=(value:InvoiceSnapshot["buyerAddress"])=>[value.line1,value.line2,value.locality,value.city,value.district,
    value.stateCode,value.pinCode,value.countryCode].filter(Boolean).join(", ");
  const text=(value:string)=>doc.font("Helvetica").fontSize(10).fillColor("#16243a").text(value);
  const heading=(value:string)=>doc.font("Helvetica-Bold").fontSize(11).fillColor("#075a64").text(value);
  const money=(value:string)=>"INR "+value;
  const ensure=(height:number)=>{if(doc.y+height>doc.page.height-68)doc.addPage();};
  const rules=new Intl.DateTimeFormat("en-IN",{dateStyle:"medium",timeZone:"Asia/Kolkata"});
  doc.fillColor("#075a64").font("Helvetica-Bold").fontSize(23).text(snapshot.seller.tradeName||snapshot.seller.legalName);
  if(snapshot.seller.tradeName&&snapshot.seller.tradeName!==snapshot.seller.legalName)text(snapshot.seller.legalName);
  text(address(snapshot.seller.registeredAddress));
  text([snapshot.seller.email,snapshot.seller.mobile].join(" / "));
  if(snapshot.seller.gstin)text("Supplier GSTIN "+snapshot.seller.gstin);
  doc.moveDown().font("Helvetica-Bold").fontSize(20).fillColor("#16243a").text(number?title:"Preview - "+title);
  text(number?number+"  |  Issued "+rules.format(stableDate):"Draft preview. Invoice number is assigned at issuance.");
  text("Order "+snapshot.orderNumber+"  |  Place of supply "+snapshot.placeOfSupply);
  text("Payment method "+snapshot.paymentMethod+"  |  Reverse charge: No");
  if(snapshot.extra?.purchaseOrder)text("Purchase order "+snapshot.extra.purchaseOrder);
  if(snapshot.extra?.projectReference)text("Project reference "+snapshot.extra.projectReference);
  doc.moveDown();
  heading("Bill to");text(snapshot.buyerName);text(address(snapshot.buyerAddress));
  if(snapshot.buyerGstin)text("Buyer GSTIN "+snapshot.buyerGstin);
  doc.moveDown(.6);heading("Ship to");text(address(snapshot.delivery));doc.moveDown();
  if(snapshot.registration==="COMPOSITION")text("Composition taxable person, not eligible to collect tax on supplies.");
  heading("Goods and charges");
  for (const [index,item] of snapshot.items.entries()) {
    const itemHeading=`${index+1}. ${item.name}`;
    doc.font("Helvetica-Bold").fontSize(11);
    ensure(doc.heightOfString(itemHeading)+70);
    heading(itemHeading);
    text([`SKU ${item.sku}`,item.hsn&&`HSN ${item.hsn}`,`${item.quantity} ${item.unit} at ${money(item.price.effective)} each`].filter(Boolean).join("  |  "));
    text(`Value ${money(item.taxable)}${taxed?"  |  GST "+money(item.gst):""}  |  Total ${money(item.total)}`);
    if(taxed&&item.taxes.length)text(item.taxes.map(part=>`${part.kind} ${part.rate}% ${money(part.value)}`).join("  /  "));
    doc.moveDown(.55);
  }
  for(const charge of snapshot.charges){
    ensure(46);heading(charge.name);
    text(money(charge.taxable)+(taxed?"  |  GST "+money(charge.gst):""));
    if(taxed&&charge.taxes.length)text(charge.taxes.map(part=>`${part.kind} ${part.rate}% ${money(part.value)}`).join("  /  "));
  }
  if(snapshot.showHsn&&taxed){
    const grouped=new Map<string,{quantity:number;value:ReturnType<typeof amount>;tax:ReturnType<typeof amount>}>();
    for(const item of snapshot.items){
      if(!item.hsn)continue;
      const key=`${item.hsn} / ${item.unit} / ${item.price.gstRate}%`;
      const row=grouped.get(key)??{quantity:0,value:amount(),tax:amount()};
      grouped.set(key,{quantity:row.quantity+item.quantity,value:row.value.plus(item.taxable),tax:row.tax.plus(item.gst)});
    }
    if(grouped.size){doc.moveDown();ensure(52);heading("HSN summary");}
    for(const [key,row] of grouped){ensure(24);text(`${key}  |  Qty ${row.quantity}  |  Value ${money(row.value.toFixed(2))}  |  GST ${money(row.tax.toFixed(2))}`);}
  }
  doc.moveDown();ensure(115);heading("Amount payable");
  text("Subtotal "+money(snapshot.subtotal));
  if(taxed){
    const taxTotals=new Map<string,ReturnType<typeof amount>>();
    for(const line of [...snapshot.items,...snapshot.charges])for(const part of line.taxes){
      taxTotals.set(part.kind,(taxTotals.get(part.kind)??amount()).plus(part.value));
    }
    for(const [kind,total] of taxTotals)text(kind+" "+money(total.toFixed(2)));
    text("Total GST "+money(snapshot.tax));
  }
  doc.font("Helvetica-Bold").fontSize(14).text(money(snapshot.total));
  if(snapshot.showWords)text(amountInWords(snapshot.total));
  doc.moveDown();
  if(snapshot.terms)text(snapshot.terms);
  if(snapshot.footer)text(snapshot.footer);
  if(snapshot.signatory){doc.moveDown();heading("Authorized signatory");text(snapshot.signatory);if(snapshot.designation)text(snapshot.designation);}
  const {count}=doc.bufferedPageRange();
  for(let index=0;index<count;index++){
    doc.switchToPage(index);
    doc.font("Helvetica").fontSize(8).fillColor("#42536a").text(`${number??"Draft preview"}  |  Page ${index+1} of ${count}`,
      42,doc.page.height-56,{lineBreak:false});
  }
  doc.end();
  return output;
}
export function renderIssued(invoice:Invoice) {
  return renderInvoice({number:invoice.number,issuedAt:invoice.issuedAt,snapshot:invoice.snapshot as InvoiceSnapshot});
}
