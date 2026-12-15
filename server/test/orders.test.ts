import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import request from "supertest";
import { afterAll,beforeAll,describe,expect,it,vi } from "vitest";
import { createApp } from "../src/app";
import { PrismaClient } from "../src/generated/prisma/client";
import { authConfig } from "../src/modules/auth/config";
import { hashPassword } from "../src/modules/auth/crypto";
import { defaults } from "../src/modules/checkout/validation";
import { amount,calculateTax } from "../src/modules/checkout/pricing";
import { balances } from "../src/modules/orders/inventory";
import { safeCell } from "../src/modules/orders/documents";
import { allocateVerifiedReservation, expireOrders, orderByNumber, orderNumber } from "../src/modules/orders/service";
import { defaults as invoiceDefaults } from "../src/modules/invoices/validation";
import { financialYear,invoiceSnapshot,serial } from "../src/modules/invoices/service";
import { amountInWords } from "../src/modules/invoices/pdf";

const mockInvoiceFiles=vi.hoisted(()=>({files:new Map<string,Uint8Array<ArrayBuffer>>(),fail:false,private:true}));
vi.mock("../src/modules/catalog/storage",async importOriginal=>{
  const original=await importOriginal<typeof import("../src/modules/catalog/storage")>();
  return {...original,createImageStorage:(key:string,bucket:string)=>{
    const base=original.createImageStorage(key,bucket);
    if(key!=="SUPABASE_INVOICE_BUCKET")return base;
    return {...base,
      async isPrivate(){return mockInvoiceFiles.private;},
      async uploadBytes(path:string,bytes:Uint8Array<ArrayBuffer>){
        if(mockInvoiceFiles.fail||mockInvoiceFiles.files.has(path))throw new Error("Fixture storage write failed");
        mockInvoiceFiles.files.set(path,bytes);
      },
      async read(path:string){
        const bytes=mockInvoiceFiles.files.get(path);
        return bytes?new Response(bytes):new Response(null,{status:404});
      },
    };
  }};
});

const csrf=(r:request.Test)=>r.set("Origin",authConfig.origin).set("X-VEYON-CSRF","1");
const checkout="/api/v1/checkout/sessions";
const orders="/api/v1/orders";
const address={line1:"Test building",line2:"Test road",locality:"Test estate",city:"Chennai",stateCode:"33",pinCode:"600001",countryCode:"IN"};

it("formats yearly references and distinguishes physical stock from available stock",()=>{
  expect(orderNumber(2026,7)).toBe("VEY-ORD-2026-000007");
  expect(balances({quantity:75,reserved:15,allocated:10,backordered:2})).toMatchObject({onHand:100,available:75,backordered:2});
});
it("uses the India financial year boundary and Indian amount wording",()=>{
  expect(financialYear(new Date("2027-03-31T18:29:59Z"))).toBe(2026);
  expect(financialYear(new Date("2027-03-31T18:30:00Z"))).toBe(2027);
  expect(serial("VEY",2026,1)).toBe("VEY/26-27/000001");
  expect(()=>serial("VEY",2026,1000000)).toThrow();
  expect(amountInWords("192798.82")).toBe("Indian rupees one lakh ninety-two thousand seven hundred ninety-eight and eighty-two paise only");
});
it("protects order and inventory boundaries",async()=>{
  const app=createApp(async()=>false);
  await request(app).get(orders).expect(401).expect("Cache-Control","private, no-store");
  await request(app).get("/api/v1/admin/inventory").expect(401);
  await request(app).get("/api/v1/admin/payments/reconciliation").expect(401);
  expect(safeCell("  =1+1")).toBe("'  =1+1");
  await csrf(request(app).post(orders)).send({}).expect(401);
});
const testUrl=process.env.AUTH_TEST_DATABASE_URL;
describe.skipIf(!testUrl)("Transactional orders and stock",()=>{
  let db:PrismaClient;
  let app:ReturnType<typeof createApp>;
  beforeAll(()=>{
    const url=new URL(testUrl!);
    if(!["localhost","127.0.0.1","[::1]"].includes(url.hostname)||url.pathname!=="/veyon_auth_test") throw Error("Use the disposable local PostgreSQL database.");
    db=new PrismaClient({adapter:new PrismaPg({connectionString:testUrl!})});
    app=createApp(async()=>true,{database:db});
  });
  afterAll(async()=>{await db?.$disconnect();});
  async function account(role:"CUSTOMER"|"SUPER_ADMIN"="CUSTOMER"){
    const email=randomUUID()+"@example.test",password=randomUUID();
    const user=await db.user.create({data:{email,role,fullName:"Test order buyer",emailVerifiedAt:new Date(),passwordHash:await hashPassword(password)}});
    const agent=request.agent(app);
    await csrf(agent.post("/api/v1/auth/login")).send({email,password}).expect(200);
    return {user,agent};
  }
  it("prevents concurrent overselling and replay, preserves snapshots, and releases commitments once",async()=>{
    const [staff,one,two]=await Promise.all([account("SUPER_ADMIN"),account(),account()]);
    const fixture=randomUUID();
    const category=await db.category.create({data:{name:fixture,slug:fixture}});
    const subcategory=await db.subcategory.create({data:{name:fixture,slug:fixture,categoryId:category.id}});
    const brand=await db.brand.create({data:{name:fixture,nameKey:fixture,slug:fixture}});
    const product=await db.product.create({data:{
      name:"Original product",sku:fixture,slug:fixture,mpn:fixture,mpnKey:fixture,quantity:5,status:"PUBLISHED",publishedAt:new Date(),
      brandId:brand.id,subcategoryId:subcategory.id,mrp:"118",sellingPrice:"118",gstRate:"18",createdById:staff.user.id,updatedById:staff.user.id,
    }});
    const zone=randomUUID(), method=randomUUID();
    const settings={...defaults,seller:{legalName:"Fixture seller",tradeName:"",gstRegistered:true,gstin:"33ABCDE1234F1Z7",
      email:"seller@example.test",mobile:"+919876543210",registeredAddress:address,dispatchAddress:address},
      zones:[{id:zone,name:"Test zone",description:"",states:["33"],pins:[],ranges:[],priority:0,active:true}],
      methods:[{id:method,zoneId:zone,name:"Test delivery",description:"",pickup:false,charge:"0",freeAt:null,minimum:"0",maximum:null,dispatch:"1 day",delivery:"2 days",priority:0,active:true}],
      payments:[
        {type:"BANK_TRANSFER",name:"Test bank",minimum:"0",maximum:null,states:[],priority:0,active:true,acceptOrders:true,instructions:"Synthetic instructions for tests",verifiedInstructions:true},
        {type:"COD",name:"Test COD",minimum:"0",maximum:null,states:[],priority:0,active:true,acceptOrders:true},
      ],
    };
    const config="/api/v1/admin/commerce-settings";
    const settingsVersion=(await staff.agent.get(config).expect(200)).body.data.version;
    await csrf(staff.agent.patch(config)).send({version:settingsVersion,value:settings}).expect(200);
    async function ready(who:typeof one,qty:number,payment:string,source="BUY_NOW"){
      const saved=(await csrf(who.agent.post("/api/v1/account/addresses")).send({...address,fullName:"Test buyer",mobile:"9876543210",type:"FACTORY"}).expect(201)).body.data;
      if(source==="CART")await csrf(who.agent.post("/api/v1/cart/items")).send({productId:product.id,quantity:qty}).expect(200);
      let quote=(await csrf(who.agent.post(checkout)).send(source==="CART"?{source,token:randomUUID(),productIds:[product.id]}:
        {source,token:randomUUID(),productId:product.id,quantity:qty}).expect(201)).body.data;
      const base=checkout+"/"+quote.id;
      async function update(section:string,value:object){
        quote=(await csrf(who.agent.patch(base+"/"+section)).send({version:quote.version,value}).expect(200)).body.data;
      }
      await update("address",{deliveryId:saved.id});
      await update("billing",{type:"INDIVIDUAL",sameAsDelivery:true,contact:{ fullName:"Test buyer",billingEmail:who.user.email,mobile:"9876543210"}});
      await update("shipping",{shippingId:method});
      await update("payment-preference",{payment});
      quote=(await csrf(who.agent.post(base+"/review")).send({version:quote.version,value:{revision:quote.revision,acceptChanges:false}}).expect(200)).body.data;
      return {who,saved,input:{checkoutId:quote.id,revision:quote.revision,key:randomUUID()}};
    }
    const a=await ready(one,4,"BANK_TRANSFER","CART");
    const b=await ready(two,4,"COD");
    const attempts=await Promise.all([a,b].map(ctx=>csrf(ctx.who.agent.post(orders)).send(ctx.input)));
    expect(attempts.map(x=>x.status).sort()).toEqual([201,409]);
    const index=attempts.findIndex(x=>x.status===201), winner=[a,b][index], loser=[b,a][index];
    const result=attempts[index].body.data;
    const replay=await csrf(winner.who.agent.post(orders)).send(winner.input).expect(201);
    expect(replay.body.data.number).toBe(result.number);
    await loser.who.agent.get(orders+"/"+result.number).expect(404);
    const committed=await db.product.findUniqueOrThrow({where:{id:product.id}});
    expect(balances(committed)).toMatchObject({onHand:5,available:1});
    expect(committed.reserved+committed.allocated).toBe(4);
    expect(await db.checkoutSession.findUnique({where:{id:winner.input.checkoutId}})).toMatchObject({status:"CONSUMED"});
    if(index===0)expect(await db.shoppingItem.count({where:{customerId:one.user.id,list:"CART",productId:product.id}})).toBe(0);
    await db.product.update({where:{id:product.id},data:{name:"Revised product",sellingPrice:"100"}});
    await csrf(winner.who.agent.patch("/api/v1/account/addresses/"+winner.saved.id)).send({line1:"Updated address"}).expect(200);
    const history=(await winner.who.agent.get(orders+"/"+result.number).expect(200)).body.data;
    expect(history.items[0].snapshot.name).toBe("Original product");
    expect(history.snapshot.delivery.line1).toBe("Test building");
    expect(history.payable).toBe("472.00");
    if (result.status==="PENDING_PAYMENT"){
      await db.order.update({where:{number:result.number},data:{paymentDue:new Date(0)}});
      await Promise.all([expireOrders(db),expireOrders(db)]);
      expect(await db.order.findUnique({where:{number:result.number}})).toMatchObject({status:"EXPIRED"});
    } else {
      await Promise.all([1,2].map(()=>csrf(winner.who.agent.post(orders+"/"+result.number+"/cancel")).send({reason:"Fixture cancellation"}).expect(200)));
    }
    expect(balances(await db.product.findUniqueOrThrow({where:{id:product.id}}))).toMatchObject({onHand:5,available:5,reserved:0,allocated:0});
    expect(await db.inventoryMovement.count({where:{order:{number:result.number}}})).toBe(2);
    await csrf(staff.agent.post("/api/v1/admin/inventory/"+product.id+"/adjustments")).send({type:"ADD",quantity:2,reason:"Fixture stock in"}).expect(200);
    expect(await db.product.findUnique({where:{id:product.id}})).toMatchObject({quantity:7});
    const pending = await ready(two,2,"BANK_TRANSFER");
    const bank = (await csrf(two.agent.post(orders)).send(pending.input).expect(201)).body.data;
    const before = balances(await db.product.findUniqueOrThrow({where:{id:product.id}}));
    expect(before).toMatchObject({onHand:7,available:5,reserved:2,allocated:0});
    // The future payment integration would supply verified state within this transaction.
    await db.$transaction(async tx => {
      await tx.order.update({where:{id:bank.id},data:{paymentStatus:"PAID",paid:bank.payable}});
      await allocateVerifiedReservation(tx,bank.id);
      await allocateVerifiedReservation(tx,bank.id);
    });
    expect(balances(await db.product.findUniqueOrThrow({where:{id:product.id}}))).toMatchObject({onHand:7,available:5,reserved:0,allocated:2});
    await csrf(two.agent.post(orders+"/"+bank.number+"/cancel")).send({reason:"Paid fixture cancellation"}).expect(409);
    await staff.agent.get("/api/v1/admin/orders/summary").expect(200);
    await staff.agent.get("/api/v1/admin/inventory/summary").expect(200);
    const inventory = await staff.agent.get("/api/v1/admin/inventory").query({search:fixture}).expect(200);
    expect(inventory.body.data.items[0]).toMatchObject({onHand:7,available:5,allocated:2});
    const movements = await staff.agent.get("/api/v1/admin/inventory/movements").query({product:product.id}).expect(200);
    expect(movements.body.data.items.map((item: {type:string}) => item.type)).toContain("STOCK_IN");
    const codCheckout=await ready(two,1,"COD");
    const codOrder=(await csrf(two.agent.post(orders)).send(codCheckout.input).expect(201)).body.data;
    const admin="/api/v1/admin/orders/"+codOrder.number;
    const action=(name:string,value:object,key=randomUUID())=>csrf(staff.agent.post(admin+"/"+name)).send({key,value});
    await action("deliver",{date:new Date().toISOString()}).expect(409);
    await action("confirm",{}).expect(200);
    await action("notes",{text:"Internal fixture note",customerVisible:false}).expect(200);
    await action("process",{}).expect(200);
    await action("start-packing",{}).expect(200);
    await action("complete-packing",{count:1,weight:"1",dimensions:"20 × 15 × 10 cm",preparedBy:"Test packer",checkedBy:"Test checker"}).expect(200);
    await staff.agent.get(admin+"/packing-slip").expect(200).expect("Content-Type",/application\/pdf/);
    await staff.agent.get(admin+"/shipping-label").expect(409);
    const shipment={method:"DIRECT",count:1,weight:"1",date:new Date().toISOString()};
    const invoiceConfig="/api/v1/admin/settings/invoice";
    const invoiceVersion=(await staff.agent.get(invoiceConfig).expect(200)).body.data.version;
    await csrf(staff.agent.patch(invoiceConfig)).send({version:invoiceVersion,value:{
      ...invoiceDefaults,registration:"REGULAR",verifiedGstin:settings.seller.gstin,signatory:"Fixture signatory",eInvoice:"NOT_REQUIRED",
    }}).expect(200);
    await action("ship",shipment).expect(409);
    const invoicePath=admin+"/invoice";
    const preview=(await csrf(staff.agent.post(invoicePath+"/preview")).send({}).expect(200)).body.data;
    expect(preview.snapshot).toMatchObject({type:"B2C_TAX",tax:"15.25",total:codOrder.payable});
    expect(preview.snapshot.items[0]).not.toHaveProperty("hsn");
    expect(preview.snapshot.items[0].taxes.map((part:{kind:string})=>part.kind)).toEqual(["CGST","SGST"]);
    const savedOrder=await orderByNumber(db,codOrder.number);
    const savedTax=savedOrder.snapshot as {billing:object;delivery:object};
    const interState={...address,city:"Bengaluru",stateCode:"29",pinCode:"560001"};
    const interstateOrder={...savedOrder,
      snapshot:{...savedTax,placeOfSupply:"29",delivery:{...savedTax.delivery,...interState},
        billing:{stateCode:"29",profile:{companyName:"Fixture B2B buyer",registeredAddress:interState}}},
      items:savedOrder.items.map(item=>{
        const line=item.snapshot as {taxable:string;gst:string;price:{effective:string;gstRate:string;priceIncludesGst:boolean}};
        const tax=calculateTax(amount(line.price.effective).mul(item.quantity),amount(line.price.gstRate),line.price.priceIncludesGst,["IGST"]);
        return {...item,snapshot:{...line,taxes:tax.taxes.map(part=>({...part,value:part.value.toFixed(2)}))}};
      }),
    };
    const interstate=invoiceSnapshot(interstateOrder,{...invoiceDefaults,registration:"REGULAR",verifiedGstin:settings.seller.gstin,
      eInvoice:"NOT_REQUIRED",signatory:"Fixture signatory"});
    expect(interstate.items[0].taxes).toEqual([{kind:"IGST",rate:"18.00",value:"15.25"}]);
    await csrf(one.agent.post(invoicePath+"/issue")).send({revision:preview.revision}).expect(403);
    mockInvoiceFiles.fail=true;
    const attemptsToIssue=await Promise.all([1,2].map(()=>csrf(staff.agent.post(invoicePath+"/issue")).send({revision:preview.revision}).expect(200)));
    const issued=attemptsToIssue[0].body.data;
    expect(attemptsToIssue[1].body.data.id).toBe(issued.id);
    expect(issued.pdfStatus).toBe("FAILED");
    expect(await db.invoice.count({where:{orderId:codOrder.id}})).toBe(1);
    expect(await db.order.findUnique({where:{id:codOrder.id}})).toMatchObject({paymentStatus:"PENDING_COLLECTION"});
    const adminInvoice="/api/v1/admin/invoices/"+issued.id;
    const buyerInvoice=orders+"/"+codOrder.number+"/invoice";
    await one.agent.get(buyerInvoice+"/pdf").expect(404);
    await two.agent.get(buyerInvoice+"/pdf").expect(503);
    mockInvoiceFiles.fail=false;
    await csrf(staff.agent.post(adminInvoice+"/retry-pdf")).send({}).expect(200);
    await two.agent.get(buyerInvoice+"/pdf").expect(200).expect("Content-Type",/application\/pdf/).expect("Cache-Control","private, no-store");
    mockInvoiceFiles.private=false;
    await two.agent.get(buyerInvoice+"/pdf").expect(503);
    mockInvoiceFiles.private=true;
    await csrf(staff.agent.post(adminInvoice+"/correction-request")).send({reason:"Review fixture billing details"}).expect(201);
    await expect(db.invoice.update({where:{id:issued.id},data:{buyerName:"Changed"}})).rejects.toThrow();
    const shipmentKey=randomUUID();
    await action("ship",shipment,shipmentKey).expect(200);
    await action("ship",shipment,shipmentKey).expect(200);
    await staff.agent.get(admin+"/shipping-label").expect(200).expect("Content-Type",/application\/pdf/);
    await two.agent.get(admin+"/shipping-label").expect(403);
    const trackingUrl=orders+"/"+codOrder.number+"/tracking";
    const courierEvent={stage:"IN_TRANSIT",date:shipment.date,source:"COURIER_WEBSITE",location:"Sorting facility",
      description:"Shipment moving to destination.",remarks:"Private carrier update"};
    await action("tracking-event",{...courierEvent,date:new Date(0).toISOString()}).expect(409);
    const trackingKey=randomUUID();
    await action("tracking-event",courierEvent,trackingKey).expect(200);
    await action("tracking-event",courierEvent,trackingKey).expect(200);
    const inTransit=(await two.agent.get(trackingUrl).expect(200)).body.data;
    expect(inTransit.shipment.number).toBe(codOrder.number.replace("-ORD-","-SHP-"));
    expect(inTransit.tracking.status).toBe("IN_TRANSIT");
    expect(inTransit.tracking.events.filter((event:{stage:string})=>event.stage==="IN_TRANSIT")).toHaveLength(1);
    expect(JSON.stringify(inTransit)).not.toContain("Private carrier update");
    await one.agent.get(trackingUrl).expect(404);
    const shipments=(await staff.agent.get("/api/v1/admin/orders").query({shipments:"1",search:inTransit.shipment.number}).expect(200)).body.data;
    expect(shipments.items.map((item:{number:string})=>item.number)).toEqual([codOrder.number]);
    expect(balances(await db.product.findUniqueOrThrow({where:{id:product.id}}))).toMatchObject({onHand:6,available:4,allocated:2});
    await action("deliver",{date:new Date().toISOString()}).expect(200);
    await action("tracking-event",{...courierEvent,stage:"PICKED_UP",description:"Historical handover."}).expect(200);
    expect((await two.agent.get(trackingUrl).expect(200)).body.data.tracking.status).toBe("DELIVERED");
    const observed=(await two.agent.get(orders+"/"+codOrder.number).expect(200)).body.data;
    expect(observed.paymentStatus).toBe("PENDING_COLLECTION");
    expect(JSON.stringify(observed)).not.toContain("Internal fixture note");
    const collection=(await csrf(staff.agent.post(admin+"/collections")).send({
      amount:codOrder.payable,date:new Date().toISOString(),method:"DIRECT",provider:"Test collector",reference:randomUUID(),
    }).expect(201)).body.data;
    await csrf(staff.agent.post("/api/v1/admin/payments/collections/"+collection.id+"/verify"))
      .send({reason:"Fixture receipt",confirmed:true}).expect(200);
    expect(await db.order.findUnique({where:{id:codOrder.id}})).toMatchObject({status:"COMPLETED",paymentStatus:"PAID"});
    const settle="/api/v1/admin/payments/settlements";
    const settlement=(await csrf(staff.agent.post(settle)).send({key:randomUUID(),provider:"Test collector",reference:randomUUID(),
      date:new Date().toISOString(),items:[{id:collection.id,gross:codOrder.payable,deductions:"2"}],
    }).expect(201)).body.data;
    expect(settlement.verifiedAt).toBeNull();
    await csrf(staff.agent.post(settle+"/"+settlement.id+"/verify")).send({confirmed:true}).expect(200);
    const reconciliation=(await staff.agent.get("/api/v1/admin/payments/reconciliation").query({search:codOrder.number}).expect(200)).body.data;
    expect(reconciliation.summary).toMatchObject({deductions:"2.00",pendingSettlement:"0.00"});
    await staff.agent.get("/api/v1/admin/orders/export?format=xlsx").expect(200);
    const register=(await two.agent.get("/api/v1/account/invoices").query({search:issued.number}).expect(200)).body.data;
    expect(register.items.map((row:{id:string})=>row.id)).toEqual([issued.id]);
    const report=(await staff.agent.get("/api/v1/admin/invoices/reports/gst-summary").query({search:issued.number}).expect(200)).body.data;
    expect(report).toMatchObject([{group:"18.00%",tax:"15.25"}]);
    const savedVersion=(await staff.agent.get(invoiceConfig).expect(200)).body.data.version;
    await csrf(staff.agent.patch(invoiceConfig)).send({version:savedVersion,value:{
      ...invoiceDefaults,registration:"REGULAR",verifiedGstin:settings.seller.gstin,signatory:"Fixture signatory",eInvoice:"NOT_REQUIRED",mode:"DISPATCH",
    }}).expect(200);
    const autoCheckout=await ready(two,1,"COD");
    const autoOrder=(await csrf(two.agent.post(orders)).send(autoCheckout.input).expect(201)).body.data;
    const autoAdmin="/api/v1/admin/orders/"+autoOrder.number;
    const autoAction=(name:string,value:object)=>csrf(staff.agent.post(autoAdmin+"/"+name)).send({key:randomUUID(),value});
    await autoAction("confirm",{}).expect(200);
    await autoAction("process",{}).expect(200);
    await autoAction("start-packing",{}).expect(200);
    await autoAction("complete-packing",{count:1,weight:"1",dimensions:"20 × 15 × 10 cm",preparedBy:"Test packer",checkedBy:"Test checker"}).expect(200);
    await autoAction("ship",{...shipment,date:new Date().toISOString()}).expect(200);
    const automatic=await db.invoice.findUniqueOrThrow({where:{orderId:autoOrder.id},include:{order:true}});
    expect(automatic).toMatchObject({pdfStatus:"READY",order:{fulfillment:"SHIPPED",paymentStatus:"PENDING_COLLECTION"}});
    expect(automatic.number).not.toBe(issued.number);
    await autoAction("deliver",{date:new Date().toISOString()}).expect(200);
    const deliveredInvoice=await db.invoice.findUniqueOrThrow({where:{orderId:autoOrder.id},include:{order:true}});
    expect(deliveredInvoice).toMatchObject({number:automatic.number,pdfStatus:"READY",
      order:{fulfillment:"DELIVERED",paymentStatus:"PENDING_COLLECTION"}});
    await two.agent.get(orders+"/"+autoOrder.number+"/invoice/pdf").expect(200).expect("Content-Type",/application\/pdf/);
  });
});
