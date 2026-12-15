const adminOrder="/admin/orders/{orderNumber}", payment="/admin/payments";
const auth=[{AccessCookie:[]}];
const path=(name:string)=>({name,in:"path",required:true,schema:{type:"string"}});
const response={200:{description:"Success"},400:{description:"Invalid request"},401:{description:"Sign-in required"},403:{description:"Super Admin access or CSRF rejected"},404:{description:"Resource unavailable"},409:{description:"Transition, idempotency or amount conflict"}};
const read=(summary:string,parameters:object[]=[])=>({get:{tags:["Order operations"],summary,security:auth,parameters,responses:response}});
const write=(summary:string,parameters:object[]=[],schema:object={type:"object"})=>({post:{tags:["Order operations"],summary,security:auth,
  parameters:[...parameters,{name:"X-VEYON-CSRF",in:"header",required:true,schema:{const:"1"}}],
  requestBody:{required:true,content:{"application/json":{schema}}},responses:response}});
const order=[path("orderNumber")], identifier=[path("id")];
const actions=["confirm","reject","process","start-packing","complete-packing","ship","out-for-delivery","tracking-event","deliver","cancel","complete","delivery-failed","retry-delivery","return-to-origin","return-received","inspect-return"];
export const orderOperationPaths={
  ["/orders/{orderNumber}/tracking"]:read("Read owned order tracking milestones and recorded courier events",order),
  ...Object.fromEntries(actions.map(action=>[adminOrder+"/"+action,write(action.replaceAll("-"," "),order,{
    type:"object",required:["key","value"],properties:{key:{type:"string",format:"uuid"},value:{type:"object"}},
  })])),
  [adminOrder+"/notes"]:{...read("Read administrative notes",order),...write("Append a note or customer update",order)},
  [adminOrder+"/operations"]:read("Read allowed actions, shipment, administrative history and collections",order),
  [adminOrder+"/available-actions"]:read("Read allowed order transitions",order),
  [adminOrder+"/timeline"]:read("Read administrative timeline",order),
  [adminOrder+"/packing-slip"]:read("Download or preview packing slip PDF",order),
  [adminOrder+"/shipping-label"]:read("Preview the internal delivery shipping label PDF",order),
  [adminOrder+"/collections"]:write("Record a COD collection after delivery",order),
  ["/admin/orders/export"]:read("Export matching orders as CSV or XLSX"),
  ["/admin/orders/analytics"]:read("Read date-filtered order and collection trends"),
  [payment+"/collections"]:read("List COD collections"),
  [payment+"/collections/summary"]:read("Summarize COD collections by review status"),
  [payment+"/collections/export"]:read("Export COD collections"),
  [payment+"/collections/{id}"]:read("Inspect COD collection",identifier),
  ...Object.fromEntries(["verify","reject","reverse"].map(action=>[payment+"/collections/{id}/"+action,write(action+" COD collection",identifier)])),
  [payment+"/settlements"]:{...read("List settlements"),...write("Record a partial or full settlement")},
  [payment+"/settlements/export"]:read("Export COD settlements"),
  [payment+"/settlements/{id}"]:read("Inspect COD settlement",identifier),
  [payment+"/settlements/{id}/verify"]:write("Verify the business received the net settlement",identifier),
  [payment+"/reconciliation"]:read("Compare customer payment and business receipts"),
};
