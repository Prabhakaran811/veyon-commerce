import { createHash } from "node:crypto";
import type { Invoice, PrismaClient } from "../../generated/prisma/client";
import { createImageStorage } from "../catalog/storage";
import { ApiError } from "../../utils/response";
import { renderIssued } from "./pdf";

const storage=createImageStorage("SUPABASE_INVOICE_BUCKET","invoices");
const checksum=(bytes:Buffer)=>createHash("sha256").update(bytes).digest("hex");
const unavailable=()=>new ApiError(503,"INVOICE_PDF_UNAVAILABLE","Invoice PDF is unavailable. A Super Admin can retry storage.");
async function read(path:string) {
  const response=await storage.read(path);
  if(!response?.ok)return null;
  const bytes=Buffer.from(await response.arrayBuffer());
  return bytes.subarray(0,5).toString()==="%PDF-"?bytes:null;
}
export async function prepareInvoicePdf(db:PrismaClient,invoice:Invoice) {
  if(invoice.pdfStatus==="READY")return;
  const path=`${invoice.financialYear}-${invoice.financialYear+1}/${invoice.id}.pdf`;
  try{
    if(!await storage.isPrivate())throw unavailable();
    const bytes=await renderIssued(invoice);
    const expected=checksum(bytes);
    try { await storage.uploadBytes(path,new Uint8Array(bytes),"application/pdf"); }
    catch {
      const existing=await read(path);
      if(!existing||checksum(existing)!==expected)throw unavailable();
    }
    await db.invoice.updateMany({where:{id:invoice.id,pdfStatus:{not:"READY"}},
      data:{pdfStatus:"READY",pdfPath:path,pdfChecksum:expected}});
  }catch{
    await db.invoice.updateMany({where:{id:invoice.id,pdfStatus:{not:"READY"}},data:{pdfStatus:"FAILED"}});
  }
}
export async function loadInvoicePdf(invoice:Invoice) {
  if(invoice.pdfStatus!=="READY"||!invoice.pdfPath||!invoice.pdfChecksum)throw unavailable();
  if(!await storage.isPrivate())throw unavailable();
  const bytes=await read(invoice.pdfPath);
  if(!bytes||checksum(bytes)!==invoice.pdfChecksum)throw unavailable();
  return bytes;
}
