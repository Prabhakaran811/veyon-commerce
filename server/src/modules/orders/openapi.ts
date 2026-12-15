const order = { in:"path",name:"orderNumber",required:true,schema:{type:"string",pattern:"^VEY-ORD-[0-9]{4}-[0-9]{6,10}$"} };
const product = {in:"path",name:"productId",required:true,schema:{type:"string",format:"uuid"}};
const csrf = {in:"header",name:"X-VEYON-CSRF",required:true,schema:{const:"1"}};
const uuid = {type:"string",format:"uuid"};
const object = (properties:object,required:string[]) => ({type:"object",additionalProperties:false,properties,required});
const query = ["page","limit","search","status","payment","sort","brand","category","product","actor","from","to","reference"].map(name=>({
  in:"query",name,schema:{type:name==="page"||name==="limit"?"integer":"string"},
}));
const op = (summary:string, {write=false,parameters=[],schema,created=false}:{write?:boolean;parameters?:object[];schema?:object;created?:boolean}={}) => ({
  tags:["Orders and inventory"],summary,security:[{AccessCookie:[]}],parameters:[...parameters,...(write?[csrf]:[])],
  ...(schema?{requestBody:{required:true,content:{"application/json":{schema}}}}:{}),
  responses:{[created?201:200]:{description:"Success"},400:{description:"Invalid input"},401:{description:"Sign in required"},
    403:{description:"Permission or CSRF check failed"},404:{description:"Owned record unavailable"},409:{description:"Order, payment, inventory or revision conflict"},
    410:{description:"Checkout expired"},429:{description:"Rate limit reached"}},
});
const adminOrders="/admin/orders", inventory="/admin/inventory", orders="/orders";
const read = (summary:string,parameters:object[] = [])=>({get:op(summary,{parameters})});
export const orderPaths = {
  [orders]:{...read("Read owned order history",query),post:op("Place an idempotent order from a reviewed checkout",{
    write:true,created:true,schema:object({checkoutId:uuid,key:uuid,revision:{type:"string",pattern:"^[a-f0-9]{64}$"}},["checkoutId","key","revision"]),
  })},
  [orders+"/{orderNumber}"]:read("Read owned immutable order details",[order]),
  [orders+"/{orderNumber}/timeline"]:read("Read owned order status changes",[order]),
  [orders+"/{orderNumber}/cancellation-eligibility"]:read("Check whole-order cancellation eligibility",[order]),
  [orders+"/{orderNumber}/cancel"]:{post:op("Cancel an eligible unpaid order",{write:true,parameters:[order],schema:object({reason:{type:"string",maxLength:250}},["reason"])})},
  [orders+"/{orderNumber}/buy-again"]:{post:op("Add eligible order lines at current catalog pricing",{write:true,parameters:[order]})},
  [adminOrders]:read("List orders as Super Admin",query),
  [adminOrders+"/summary"]:read("Read aggregate order and inventory metrics"),
  [adminOrders+"/{orderNumber}"]:read("Inspect an order as Super Admin",[order]),
  [inventory]:read("List stock balances and catalog information",query),
  [inventory+"/summary"]:read("Aggregate stock by unit"),
  [inventory+"/low-stock"]:read("List stock at or below the configured threshold",query),
  [inventory+"/reservations"]:read("List active and historical inventory commitments",query),
  [inventory+"/movements"]:read("List append-only stock movements",query),
  [inventory+"/{productId}"]:read("Inspect a product inventory balance",[product]),
  [inventory+"/{productId}/adjustments"]:{post:op("Adjust single-location stock without reducing commitments",{write:true,parameters:[product],
    schema:object({type:{enum:["ADD","REMOVE","CORRECT","THRESHOLD"]},quantity:{type:"integer",minimum:0},reason:{type:"string"},
      reference:{type:"string"},remarks:{type:"string"}},["type","quantity","reason"])})},
  [inventory+"/{productId}/settings"]:{patch:op("Update tracking or backorder settings",{write:true,parameters:[product],
    schema:object({trackStock:{type:"boolean"},allowBackorder:{type:"boolean"},reason:{type:"string"}},["reason"])})},
};
