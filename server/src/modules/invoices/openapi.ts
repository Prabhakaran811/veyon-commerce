import { z } from "zod";
import { invoiceSettings, invoiceText } from "./validation";

const path=(name:string)=>({in:"path",name,required:true,schema:{type:"string"}});
const id=path("id"),orderNumber=path("orderNumber");
const responses={200:{description:"Success"},400:{description:"Invalid input"},401:{description:"Sign-in required"},
  403:{description:"Permission or origin check failed"},404:{description:"Invoice unavailable"},409:{description:"Invoice requires review"},
  503:{description:"Invoice PDF unavailable"}};
const read=(summary:string,parameters:object[]=[])=>({summary,tags:["Invoices"],security:[{AccessCookie:[]}],parameters,responses});
const write=(summary:string,parameters:object[],schema?:z.ZodType)=>({
  ...read(summary,[...parameters,{in:"header",name:"X-VEYON-CSRF",required:true,schema:{const:"1"}}]),
  ...(schema?{requestBody:{required:true,content:{"application/json":{schema:z.toJSONSchema(schema,{io:"input",unrepresentable:"any"})}}}}:{}),
});
const admin="/admin/invoices",order="/admin/orders/{orderNumber}/invoice";
const filters=["page","limit","search","from","to","type","format"].map(name=>({in:"query",name,schema:{type:"string"}}));
export const invoicePaths={
  "/admin/settings/invoice":{get:read("Read invoice settings"),patch:write("Update versioned invoice settings",[],z.object({version:z.number().int(),value:invoiceSettings}))},
  [order]:{get:read("Read the issued invoice for an order",[orderNumber])},
  [order+"/preview"]:{post:write("Preview an eligible order without consuming an invoice number",[orderNumber])},
  [order+"/issue"]:{post:write("Issue one immutable invoice per order",[orderNumber],z.object({revision:z.string()}))},
  [admin]:{get:read("List issued invoices",filters)},
  [admin+"/summary"]:{get:read("Read issued invoice totals by document type",filters)},
  [admin+"/export"]:{get:read("Export the invoice register",filters)},
  [admin+"/{id}"]:{get:read("Read an issued invoice snapshot",[id])},
  [admin+"/{id}/history"]:{get:read("Read invoice activity",[id])},
  [admin+"/{id}/pdf"]:{get:read("Download the private PDF as Super Admin",[id])},
  [admin+"/{id}/retry-pdf"]:{post:write("Retry storing the issued invoice PDF",[id])},
  [admin+"/{id}/correction-request"]:{post:write("Record a correction request without editing the invoice",[id],z.object({reason:invoiceText(500)}))},
  [admin+"/reports/{report}"]:{get:read("Read or export GST, HSN or state totals",[path("report"),...filters])},
  "/account/invoices":{get:read("List the signed-in customer's issued invoices",filters)},
  "/orders/{orderNumber}/invoice":{get:read("Read the invoice for an owned order",[orderNumber])},
  "/orders/{orderNumber}/invoice/pdf":{get:read("Download an owned order's private invoice PDF",[orderNumber])},
};
