import PDFDocument from "pdfkit";
import { writeRecordsWorkbook } from "./xlsx";
import type { Response } from "express";
import { present, type orderByNumber } from "./service";
import { ApiError } from "../../utils/response";

export const safeCell = (value:string) => /^\s*[=+@\-]|^[\t\r\n]/.test(value) ? "'" + value : value;
export async function exportRows(res:Response,name:string,format:"csv"|"xlsx"|undefined,headings:string[],rows:string[][]) {
  const values=[headings,...rows].map(row=>row.map(safeCell));
  res.attachment(name+"."+(format??"csv"));
  if(format==="xlsx"){
    return res.send(Buffer.from(writeRecordsWorkbook(values[0], values.slice(1))));
  }
  return res.type("text/csv").send("\uFEFF"+values.map(row=>row.map(cell=>'"'+cell.replaceAll('"','""')+'"').join(",")).join("\r\n"));
}
export function packingSlip(order:Awaited<ReturnType<typeof orderByNumber>>) {
  const ops=order.operations as {packing?:{at?:string;count?:number;preparedBy?:string;checkedBy?:string;remarks?:string}};
  if(!ops.packing)throw new ApiError(409,"PACKING_INCOMPLETE","Complete packing before generating a slip.");
  const delivery=(order.snapshot as {delivery?:Record<string,unknown>}).delivery??{};
  const fields=(keys:string[])=>keys.map(key=>delivery[key]).filter(Boolean).join(", ");
  const pdf=new PDFDocument({size:"A4",margin:50,info:{Title:"Packing slip "+order.number}});
  const chunks:Buffer[]=[];
  const output=new Promise<Buffer>((resolve,reject)=>{
    pdf.on("data",(chunk:Buffer)=>chunks.push(chunk));
    pdf.on("end",()=>resolve(Buffer.concat(chunks)));
    pdf.on("error",reject);
  });
  pdf.fillColor("#075a64").fontSize(22).text("VEYON Commerce");
  pdf.fillColor("#16243a").fontSize(15).text("Packing slip").moveDown();
  pdf.fontSize(10).text(order.number).text("Ordered "+order.placedAt.toISOString().slice(0,10)).text("Packed "+ops.packing.at?.slice(0,10)).moveDown();
  pdf.font("Helvetica-Bold").text("Delivery recipient").font("Helvetica");
  pdf.text(fields(["fullName","company"])).text(fields(["line1","line2","locality","landmark","city","district","pinCode","countryCode"]));
  pdf.text(fields(["mobile"])).moveDown();
  pdf.font("Helvetica-Bold").text("Items").font("Helvetica");
  for(const item of order.items){
    const p=item.snapshot as {name?:string;sku?:string;mpn?:string;unit?:string};
    pdf.text((p.name??"Item")+" - "+item.quantity+" "+(p.unit??""));
    pdf.fillColor("#42536a").text([p.sku&&"SKU "+p.sku,p.mpn&&"MPN "+p.mpn].filter(Boolean).join("   ")).fillColor("#16243a").moveDown(.4);
  }
  pdf.moveDown().text("Packages: "+ops.packing.count);
  pdf.text("Prepared by: "+ops.packing.preparedBy).text("Checked by: "+ops.packing.checkedBy);
  if(ops.packing.remarks)pdf.text("Packing instructions: "+ops.packing.remarks);
  pdf.end();
  return output;
}

export function shippingLabel(order:Awaited<ReturnType<typeof orderByNumber>>) {
  const { shipment, outstanding } = present(order);
  if (!shipment || shipment.method === "PICKUP" || order.fulfillment === "CANCELLED") {
    throw new ApiError(409,"SHIPPING_LABEL_UNAVAILABLE","Record a valid delivery shipment before printing a label.");
  }
  const snapshot = order.snapshot as {
    delivery?: Record<string, string | undefined>;
    seller?: { tradeName?: string; legalName?: string; mobile?: string; dispatchAddress?: Record<string, string | undefined> };
  };
  const address = (data: Record<string, string | undefined> = {}) =>
    [data.line1,data.line2,data.locality,data.city,data.district,data.stateCode,data.pinCode].filter(Boolean).join(", ");
  const delivery = snapshot.delivery ?? {};
  const seller = snapshot.seller;
  const doc = new PDFDocument({size:"A5",margin:32,info:{Title:shipment.number+" Shipping Label"}});
  const chunks: Buffer[] = [];
  const output = new Promise<Buffer>((resolve,reject)=>{
    doc.on("data",(chunk:Buffer)=>chunks.push(chunk));
    doc.on("end",()=>resolve(Buffer.concat(chunks)));
    doc.on("error",reject);
  });
  doc.font("Helvetica-Bold").fontSize(22).text("Shipping label");
  doc.fontSize(14).text(shipment.number);
  doc.font("Helvetica").fontSize(11).text(order.number).moveDown();
  doc.font("Helvetica-Bold").text("SHIP TO");
  doc.font("Helvetica").text([delivery.fullName,delivery.company].filter(Boolean).join(" / "))
    .text(address(delivery)).text(delivery.mobile??"").moveDown();
  doc.font("Helvetica-Bold").text("RETURN ADDRESS");
  doc.font("Helvetica").text(seller?.tradeName??seller?.legalName??"VEYON Commerce")
    .text(address(seller?.dispatchAddress)).text(seller?.mobile??"").moveDown();
  doc.font("Helvetica-Bold").text("SHIPMENT");
  doc.font("Helvetica").text([shipment.carrier??shipment.method?.replaceAll("_"," "),shipment.tracking,shipment.consignment].filter(Boolean).join(" / "));
  if (shipment.count) doc.text("Packages "+shipment.count);
  if (order.paymentMethod === "COD") doc.font("Helvetica-Bold").text("COD outstanding INR "+outstanding);
  doc.end();
  return output;
}
