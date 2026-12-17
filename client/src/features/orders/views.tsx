"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowDownUp, ChevronDown, ClipboardList, Search, SlidersHorizontal, Truck } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { ProductImage } from "@/features/products/card";
import { rupees } from "@/features/products/model";
import { ensureAccess, useSession } from "@/features/auth/use-session";
import { ApiRequestError, getApiData, mutateApiData } from "@/services/api";
import { AdminOrderOperations } from "./operations";
import { OrderInvoice } from "@/features/invoices/views";
import { assetUrl } from "@/features/products/model";

const record = z.object({
  number: z.string(), status: z.string(), paymentStatus: z.string(), fulfillment: z.string(), paymentMethod: z.string(),
  purchaseType: z.string(), placedAt: z.string(), payable: z.string(), paid: z.string(), outstanding: z.string(), paymentDue: z.string().nullable(),
  customerName: z.string().optional(),
  shipment:z.object({number:z.string().optional(),count:z.number().optional(),method:z.string().optional(),carrier:z.string().optional(),tracking:z.string().optional(),consignment:z.string().optional(),expected:z.string().optional(),
    pickupHours:z.string().optional(),pickupInstructions:z.string().optional()}).nullable().optional(),
  snapshot: z.object({
    delivery: z.record(z.string(),z.unknown()), billing: z.record(z.string(),z.unknown()),
    shipping: z.object({name:z.string(),dispatch:z.string(),delivery:z.string()}),
    summary: z.record(z.string(),z.unknown()), extra: z.record(z.string(),z.unknown()).nullable(),
    seller:z.object({dispatchAddress:z.record(z.string(),z.unknown()).optional()}).nullable().optional(),
    paymentInstructions: z.string().nullable().optional(),
  }),
  items: z.array(z.object({ id:z.string(), quantity:z.number(), backordered:z.number(), snapshot:z.object({
    name:z.string(),slug:z.string(),sku:z.string(),mpn:z.string().nullable(),brand:z.string().optional(),unit:z.string(),
    images:z.array(z.object({url:z.string(),alt:z.string()})),total:z.string(),taxable:z.string(),gst:z.string(),
    price:z.object({final:z.string(),mrp:z.string().nullable(),gstRate:z.string()}),
  }) })),
  history: z.array(z.object({status:z.string(),reason:z.string(),createdAt:z.string()})),
});
const listing = z.object({items:z.array(record),total:z.number(),page:z.number(),limit:z.number()});
type Order = z.output<typeof record>;
const panel = "space-y-3 rounded-xl border border-border bg-background p-4 sm:p-6";
const field = "rounded-md border border-border bg-background px-3 py-2 text-sm";
const defaultFilters = {search:"",status:"",payment:"",fulfillment:"",from:"",to:"",sort:"newest"};
const label = (v: string) => v.toLowerCase().replaceAll("_"," ").replace(/\b\w/g, char => char.toUpperCase());
const date = (v: string) => new Intl.DateTimeFormat("en-IN",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Kolkata"}).format(new Date(v));
const text = (v: unknown) => typeof v === "string" ? v : "";
export async function orderRequest<T>(run: () => Promise<T>) {
  try { return await run(); } catch (err) {
    if (!(err instanceof ApiRequestError) || err.status !== 401) throw err;
    await ensureAccess(); return run();
  }
}
function status(row: Order) {
  return <p className="flex flex-wrap gap-2 text-xs font-semibold">
    {[row.status,row.paymentStatus,row.fulfillment].map((value,index) => <span key={index} className="rounded bg-muted px-2 py-1">{label(value)}</span>)}
  </p>;
}
function OrderCard({row,admin,shipments}:{row:Order;admin:boolean;shipments:boolean}) {
  const href=(admin?"/admin/orders/":"/account/orders/")+row.number;
  const shipment=[row.shipment?.number,row.shipment?.carrier,row.shipment?.tracking,row.shipment?.consignment,row.shipment?.expected].filter(Boolean);
  return <article className="overflow-hidden rounded-xl border border-border bg-background shadow-sm">
    <header className="flex flex-wrap items-start justify-between gap-2 border-b border-border bg-muted/45 px-4 py-3">
      <div>
        <h2 className="font-bold"><Link href={href} className="hover:text-primary hover:underline">{row.number}</Link></h2>
        <p className="text-xs text-muted-foreground">{date(row.placedAt)}{row.customerName && " · "+row.customerName}</p>
      </div>
      <div className="sm:text-right"><p className="text-xs text-muted-foreground">Order total</p><p className="font-bold tabular-nums">{rupees(row.payable)}</p></div>
    </header>
    <div className="space-y-3 p-4">
      <dl className="flex flex-wrap gap-2 text-xs">
        <div className="flex items-center gap-1.5 rounded-md bg-muted px-2 py-1"><dt className="text-muted-foreground">Order</dt><dd className="font-semibold">{label(row.status)}</dd></div>
        <div className="flex items-center gap-1.5 rounded-md bg-muted px-2 py-1"><dt className="text-muted-foreground">Payment</dt><dd className="font-semibold">{label(row.paymentStatus)}</dd></div>
        <div className={"flex items-center gap-1.5 rounded-md px-2 py-1 "+(row.fulfillment==="DELIVERED"?"bg-accent text-accent-foreground":"bg-muted")}><dt className="sr-only">Fulfillment</dt><Truck size={14} aria-hidden="true" /><dd className="font-semibold">{label(row.fulfillment)}</dd></div>
      </dl>
      {shipments&&shipment.length>0&&<p className="break-words text-sm">{shipment.join(" · ")}</p>}
      <ul className="grid gap-2 @min-[40rem]:grid-cols-2">
        {row.items.slice(0,4).map(item => <li key={item.id} className="flex min-w-0 items-center gap-2.5 text-sm">
          <ProductImage className="relative size-11 shrink-0 border border-border bg-white [&>img]:absolute [&>img]:inset-0" url={item.snapshot.images[0]?.url} />
          <span className="min-w-0 break-words">{item.snapshot.name} <span className="whitespace-nowrap text-muted-foreground">× {item.quantity}</span></span>
        </li>)}
      </ul>
      {row.items.length>4&&<p className="text-xs text-muted-foreground">+{row.items.length-4} more product lines</p>}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
        <p className="text-xs text-muted-foreground">{label(row.purchaseType)} · {row.paymentMethod==="COD"?"Cash on delivery":label(row.paymentMethod)}</p>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm" variant="secondary"><Link href={href}>View details</Link></Button>
          {!admin&&<Button asChild size="sm"><Link href={href+"/track"}><Truck size={16} aria-hidden="true" />Track order</Link></Button>}
        </div>
      </div>
    </div>
  </article>;
}
export function OrdersList({ owner, admin = false, shipments = false }: {owner:string;admin?:boolean;shipments?:boolean}) {
  const session = useSession();
  const [page,setPage] = useState(1);
  const [filters,setFilters] = useState(defaultFilters);
  const [search,setSearch] = useState("");
  const path = admin ? "/admin/orders" : "/orders";
  const query = useQuery({ queryKey:["orders",owner,path,page,filters,shipments],enabled:session.data?.id === owner,gcTime:0,retry:false,
    queryFn: async ({signal}) => {
      const params = new URLSearchParams({page:String(page)});
      if(shipments) params.set("shipments","1");
      for(const [key,value] of Object.entries(filters)) if(value) params.set(key,value);
      return (await orderRequest(() => getApiData(path+"?"+params,listing,signal,{"X-VEYON-Account":owner}))).data;
    } });
  const change = (key:keyof typeof filters,value:string) => {setPage(1);setFilters({...filters,[key]:value});};
  const activeFilters = [filters.status,filters.payment,filters.fulfillment,filters.from,filters.to].filter(Boolean).length;
  const hasChanges = Boolean(activeFilters || filters.search || search || filters.sort !== defaultFilters.sort);
  const reset = () => {setFilters(defaultFilters);setSearch("");setPage(1);};
  if (session.isPending) return <p className={panel} role="status">Loading orders…</p>;
  if (session.data?.id !== owner) return <p role="alert">Sign in to view orders.</p>;
  return <section className="@container space-y-3">
    <div className="space-y-2 rounded-xl border border-border bg-background p-3 shadow-sm">
      <div className="flex flex-wrap items-center gap-2">
        <form role="search" aria-label="Search orders" className="flex min-w-0 flex-1 basis-64 items-center gap-2 rounded-lg border border-border bg-muted/40 p-1 pl-2.5 focus-within:border-primary/60" onSubmit={event=>{
          event.preventDefault();change("search",search.trim());
        }}>
          <Search size={17} className="shrink-0 text-muted-foreground" aria-hidden="true" />
          <input type="search" aria-label="Order search" maxLength={100} className="min-h-9 min-w-0 flex-1 rounded bg-transparent px-1 text-sm focus-visible:outline-2 focus-visible:outline-ring" value={search} onChange={e=>{setSearch(e.target.value);if(!e.target.value)change("search","");}} placeholder={shipments?"Shipment or tracking number":admin?"Order number or customer":"Search by order number"}/>
          <Button size="sm" type="submit" className="shrink-0">Search</Button>
        </form>
        <label className="flex items-center gap-1.5 text-sm font-medium"><ArrowDownUp size={16} aria-hidden="true" />Sort
          <select className={field} value={filters.sort} onChange={e=>change("sort",e.target.value)}><option value="newest">Newest</option><option value="oldest">Oldest</option></select>
        </label>
      </div>
      <details className="group rounded-lg bg-muted/45">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-sm font-semibold [&::-webkit-details-marker]:hidden">
          <SlidersHorizontal size={16} aria-hidden="true" />Filters{activeFilters>0&&` (${activeFilters})`}
          <ChevronDown size={16} className="ml-auto transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="grid gap-2.5 border-t border-border p-3 @min-[30rem]:grid-cols-2 @min-[50rem]:grid-cols-4">
      <label className="grid gap-1 text-sm">Order status<select className={field} value={filters.status} onChange={e=>change("status",e.target.value)}>
        <option value="">All</option>{["PENDING_PAYMENT","PLACED","CONFIRMED","PROCESSING","COMPLETED","CANCELLED","REJECTED","EXPIRED"].map(v=><option key={v} value={v}>{label(v)}</option>)}</select></label>
      <label className="grid gap-1 text-sm">Payment status<select className={field} value={filters.payment} onChange={e=>change("payment",e.target.value)}>
        <option value="">All</option>{["PENDING","PENDING_COLLECTION","PARTIALLY_PAID","PAID"].map(v=><option key={v} value={v}>{label(v)}</option>)}</select></label>
      {admin&&<label className="grid gap-1 text-sm">Fulfillment<select className={field} value={filters.fulfillment} onChange={e=>change("fulfillment",e.target.value)}>
        <option value="">All</option>{["ALLOCATED","PACKING","PACKED","SHIPPED","OUT_FOR_DELIVERY","DELIVERED","DELIVERY_FAILED","RETURN_TO_ORIGIN","RETURNED"].map(v=><option key={v} value={v}>{label(v)}</option>)}</select></label>}
      <label className="grid gap-1 text-sm">From<input type="date" className={field} value={filters.from} onChange={e=>change("from",e.target.value)}/></label>
      <label className="grid gap-1 text-sm">To<input type="date" className={field} value={filters.to} onChange={e=>change("to",e.target.value)}/></label>
        </div>
      </details>
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-sm">
        <p role="status" className="font-semibold">{query.isFetching?"Loading orders…":query.data?`${query.data.total} ${query.data.total===1?"order":"orders"}`:""}</p>
        {hasChanges&&<button type="button" className="rounded px-2 py-1 text-xs font-semibold text-primary hover:underline" onClick={reset}>Clear search and filters</button>}
      </div>
    </div>
    {admin&&<div className="flex gap-4 text-sm text-primary">{["csv","xlsx"].map(format=><a key={format} href={assetUrl("/admin/orders/export?"+new URLSearchParams({
      ...Object.fromEntries(Object.entries(filters).filter(([,value])=>value)),...(shipments?{shipments:"1"}:{}),format,
    }))}>Export {format.toUpperCase()}</a>)}</div>}
    {query.isError && <div className={panel} role="alert"><p>{query.error.message}</p><Button onClick={() => void query.refetch()}>Retry</Button></div>}
    {query.data?.items.length===0 && <div className={panel}><p className="flex items-center gap-2"><ClipboardList size={18} aria-hidden="true" />No orders match your search or filters.</p></div>}
    {query.data?.items.map(row => <OrderCard key={row.number} row={row} admin={admin} shipments={shipments} />)}
    {query.data && (page>1 || query.data.total>query.data.limit) && <div className="flex items-center gap-3 text-sm"><Button size="sm" variant="secondary" disabled={page===1} onClick={()=>setPage(page-1)}>Previous</Button>
      Page {page} <Button size="sm" variant="secondary" disabled={page*query.data.limit>=query.data.total} onClick={()=>setPage(page+1)}>Next</Button></div>}
  </section>;
}
function showAddress(address: Record<string,unknown>) {
  return ["fullName","company","line1","line2","locality","landmark","city","district","stateCode","pinCode","countryCode","mobile","instructions"]
    .map(key => text(address[key])).filter(Boolean).join(", ");
}
export function OrderDetails({owner,number,admin=false,confirmation=false}: {owner:string;number:string;admin?:boolean;confirmation?:boolean}) {
  const session=useSession();
  const client=useQueryClient();
  const [notice,setNotice]=useState("");
  const [reason,setReason]=useState("");
  const [cancelling,setCancelling]=useState(false);
  const path=(admin?"/admin/orders/":"/orders/")+encodeURIComponent(number);
  const headers={"X-VEYON-Account":owner};
  const query=useQuery({queryKey:["orders",owner,path],enabled:session.data?.id===owner,gcTime:0,retry:false,refetchInterval:30000,
    queryFn:async({signal})=>(await orderRequest(()=>getApiData(path,record,signal,headers))).data});
  const action=useMutation({
    mutationFn: async (kind:"cancel"|"buy-again") => kind==="cancel"
      ? (await orderRequest(()=>mutateApiData(path+"/cancel","POST",{reason},record,headers))).data.number+" cancelled."
      : await orderRequest(async()=>{const {data}=await mutateApiData(path+"/buy-again","POST",undefined,z.object({added:z.number(),unavailable:z.array(z.string())}),headers);
        return data.added+" product lines added at current prices. "+data.unavailable.join(" ");}),
    onSuccess:(message)=>{setNotice(message);setCancelling(false);void client.invalidateQueries();},
    onError:(error)=>setNotice(error instanceof Error?error.message:"The action failed."),
  });
  if (session.isPending || (query.isPending && session.data?.id===owner)) return <p className={panel} role="status">Loading order…</p>;
  if (session.data?.id!==owner) return <p role="alert">Sign in to view this order.</p>;
  if (!query.data) return <div className={panel} role="alert"><p>{query.error?.message ?? "Order unavailable."}</p><Button onClick={()=>void query.refetch()}>Retry</Button></div>;
  const row=query.data;
  const billing=row.snapshot.billing;
  const profile=z.record(z.string(),z.unknown()).safeParse(billing.profile ?? billing.contact).data ?? {};
  const billingAddress=z.record(z.string(),z.unknown()).safeParse(billing.address ?? profile.registeredAddress).data ?? {};
  const canCancel=["PLACED","PENDING_PAYMENT"].includes(row.status) && row.paid==="0.00" && row.paymentStatus!=="PAID";
  return <div className="space-y-4">
    <section className={panel}><h2 className="text-xl font-bold">{row.number}</h2><p>{date(row.placedAt)} · {label(row.paymentMethod)}</p>
      {status(row)}<p className="text-lg font-bold">Order total {rupees(row.payable)}</p><p className="text-sm">Paid {rupees(row.paid)} · Outstanding {rupees(row.outstanding)}</p>
      {confirmation && <p className="text-sm">Your order is recorded. {row.paymentStatus==="PENDING_COLLECTION"?"Payment is due on delivery.":"Check your payment status below."}</p>}
      {row.status==="PENDING_PAYMENT" && row.paymentDue && <div className="space-y-2 rounded border p-3">
        <strong>Payment deadline {date(row.paymentDue)}</strong><p className="whitespace-pre-wrap text-sm">{row.snapshot.paymentInstructions}</p>
        <p className="text-sm">Use order number {row.number} as your payment reference. Payment verification is pending.</p>
      </div>}
    </section>
    <section className={panel}><h2 className="font-bold">Ordered products</h2>{row.items.map(item=><article className="flex flex-wrap items-start gap-3 border-b pb-3" key={item.id}>
      <ProductImage className="size-16" url={item.snapshot.images[0]?.url} alt={item.snapshot.images[0]?.alt}/>
      <div className="flex-1 text-sm"><strong>{item.snapshot.name}</strong><p>{item.snapshot.brand} · SKU {item.snapshot.sku}{item.snapshot.mpn && " · MPN "+item.snapshot.mpn}</p>
        <p>{item.quantity} {item.snapshot.unit} × {rupees(item.snapshot.price.final)} · GST {item.snapshot.price.gstRate}%</p>
        {item.backordered>0 && <p>{item.backordered} backordered</p>}</div><strong>{rupees(item.snapshot.total)}</strong>
    </article>)}
    <dl className="text-sm">{([["taxable","Taxable subtotal"],["productDiscount","Product discount"],["offerSavings","Offer savings"],["productTax","Product GST"],["shipping","Delivery charge"],["shippingTax","Delivery GST"]] as const)
      .map(([key,title])=><div key={key} className="flex justify-between"><dt>{title}</dt><dd>{rupees(text(row.snapshot.summary[key])||"0.00")}</dd></div>)}</dl></section>
    <div className="grid gap-4 md:grid-cols-2"><section className={panel}><h2 className="font-bold">Delivery</h2><p className="text-sm">{showAddress(row.snapshot.delivery)}</p>
      {row.shipment&&<p className="text-sm">{[row.shipment.carrier,row.shipment.tracking,row.shipment.consignment,row.shipment.expected].filter(Boolean).join(" · ")}</p>}
      <p className="text-sm">{row.snapshot.shipping.name} · Estimated dispatch {row.snapshot.shipping.dispatch} · Estimated delivery {row.snapshot.shipping.delivery}</p></section>
      <section className={panel}><h2 className="font-bold">Billing · {label(row.purchaseType)}</h2><p className="text-sm">
        {[profile.companyName,profile.contactName,profile.fullName,profile.billingEmail,profile.mobile,profile.gstin].map(text).filter(Boolean).join(" · ")}</p>
        <p className="text-sm">{showAddress(billingAddress)}</p></section></div>
    {row.snapshot.extra && Object.values(row.snapshot.extra).some(Boolean) && <section className={panel}><h2 className="font-bold">Order information</h2>
      {Object.entries(row.snapshot.extra).filter(([,value])=>value).map(([key,value])=><p className="text-sm" key={key}>{key.replace(/([A-Z])/g," $1")}: {text(value)}</p>)}</section>}
    <section className={panel}><h2 className="font-bold">Order timeline</h2>{row.history.map((event,index)=><div className="border-l-2 pl-3 text-sm" key={index}>
      <strong>{label(event.status)}</strong> · {date(event.createdAt)}<p>{event.reason}</p></div>)}</section>
    <OrderInvoice number={row.number} owner={owner} admin={admin} orderStatus={row.status} fulfillment={row.fulfillment}/>
    {admin&&<AdminOrderOperations number={row.number} delivered={row.fulfillment==="DELIVERED"} isCod={row.paymentMethod==="COD"}
      orderItems={row.items.map(item=>({id:item.id,name:item.snapshot.name,quantity:item.quantity}))}/>}
    {!admin && <div className="flex flex-wrap gap-2">
      <Button asChild variant="secondary"><Link href={"/account/orders/"+row.number+"/track"}>Track order</Link></Button>
      <Button asChild variant="secondary"><Link href="/account/orders">My Orders</Link></Button>
      <Button asChild variant="secondary"><Link href="/products">Continue Shopping</Link></Button>
      <Button disabled={action.isPending} onClick={()=>action.mutate("buy-again")}>Buy Again</Button>
      {canCancel && <Button variant="ghost" onClick={()=>setCancelling(true)}>Cancel Order</Button>}
    </div>}
    {cancelling && <form className={panel} onSubmit={event=>{event.preventDefault();action.mutate("cancel");}}>
      <label className="grid gap-2 text-sm">Why are you cancelling?<textarea className={field} value={reason} onChange={event=>setReason(event.target.value)} required maxLength={250}/></label>
      <Button type="submit" disabled={action.isPending||!reason.trim()}>Confirm cancellation</Button> <Button variant="secondary" onClick={()=>setCancelling(false)}>Keep order</Button>
    </form>}
    {notice && <p className={panel} role="status">{notice}</p>}
  </div>;
}

const trackingRecord=record.extend({tracking:z.object({status:z.string(),events:z.array(z.object({
  id:z.string(),stage:z.string(),date:z.string(),description:z.string().optional(),location:z.string().optional(),
}))})});

export function OrderTracking({owner,number}:{owner:string;number:string}) {
  const session=useSession();
  const path="/orders/"+encodeURIComponent(number)+"/tracking";
  const query=useQuery({queryKey:["orders",owner,path],enabled:session.data?.id===owner,gcTime:0,retry:false,refetchInterval:30000,
    queryFn:async({signal})=>(await orderRequest(()=>getApiData(path,trackingRecord,signal,{"X-VEYON-Account":owner}))).data});
  if(session.isPending || (query.isPending&&session.data?.id===owner)) return <p className={panel} role="status">Loading tracking…</p>;
  if(session.data?.id!==owner) return <p role="alert">Sign in to track this order.</p>;
  if(!query.data) return <section className={panel} role="alert"><p>{query.error?.message??"Tracking is unavailable."}</p><Button onClick={()=>void query.refetch()}>Retry</Button></section>;
  const row=query.data;
  const shipment=row.shipment;
  const pickup=shipment?.method==="PICKUP";
  const trackingReference=shipment?.tracking??shipment?.consignment;
  return <div className="space-y-4">
    <section className={panel}>
      <p className="text-sm text-muted-foreground">{row.number}{shipment?.number&&" · "+shipment.number}</p>
      <h2 className="text-2xl font-bold">{label(row.tracking.status)}</h2>
      <p>{pickup?"Customer pickup":row.snapshot.shipping.name}</p>
      {!pickup&&<p>Estimated delivery {shipment?.expected??row.snapshot.shipping.delivery}</p>}
      {row.paymentMethod==="COD"&&<p>COD outstanding {rupees(row.outstanding)}</p>}
    </section>
    <div className="grid gap-4 md:grid-cols-2">
      <section className={panel}><h2 className="text-lg font-bold">Tracking timeline</h2>
        <ol className="space-y-4 border-l-2 border-primary/30 pl-4">
          {row.tracking.events.map(event=><li key={event.id}>
            <p className="font-semibold">{label(event.stage)}</p>
            <time className="text-sm text-muted-foreground" dateTime={event.date}>{date(event.date)}</time>
            {event.location&&<p className="text-sm">{event.location}</p>}
            {event.description&&<p className="text-sm">{event.description}</p>}
          </li>)}
        </ol>
      </section>
      <section className={panel}><h2 className="text-lg font-bold">{pickup?"Pickup details":"Shipment details"}</h2>
        {!pickup&&<p className="text-sm">{showAddress(row.snapshot.delivery)}</p>}
        {pickup&&row.snapshot.seller?.dispatchAddress&&<p className="text-sm">{showAddress(row.snapshot.seller.dispatchAddress)}</p>}
        {pickup&&shipment.pickupHours&&<p className="text-sm">{shipment.pickupHours}</p>}
        {pickup&&shipment.pickupInstructions&&<p className="text-sm">{shipment.pickupInstructions}</p>}
        {shipment?.carrier&&<p>{shipment.carrier}</p>}
        {trackingReference&&<p>Tracking reference {trackingReference}</p>}
        {shipment?.count&&<p>Packages {shipment.count}</p>}
        {row.items.map(item=><div key={item.id} className="flex items-center gap-3 text-sm">
          <ProductImage className="size-12" url={item.snapshot.images[0]?.url} alt={item.snapshot.images[0]?.alt}/>
          <span>{item.snapshot.name} × {item.quantity}</span>
        </div>)}
      </section>
    </div>
    <div className="flex flex-wrap gap-3">
      <Button asChild variant="secondary"><Link href={"/account/orders/"+row.number}>View order details</Link></Button>
      <Button asChild variant="ghost"><Link href="/products">Continue shopping</Link></Button>
    </div>
  </div>;
}
