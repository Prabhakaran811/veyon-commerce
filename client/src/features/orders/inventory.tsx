"use client";

import { useState } from "react";
import { useMutation,useQuery,useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { ProductImage, Availability } from "@/features/products/card";
import { cardSchema,rupees } from "@/features/products/model";
import { getApiData,mutateApiData } from "@/services/api";
import { orderRequest } from "./views";

const balance = z.object({ onHand:z.number(),available:z.number(),reserved:z.number(),allocated:z.number(),backordered:z.number() });
const stock = cardSchema.extend({...balance.shape,lowStock:z.number(),trackStock:z.boolean(),allowBackorder:z.boolean(),updatedAt:z.string(),lastMovement:z.string().nullable()});
const movement = z.object({id:z.uuid(),type:z.string(),quantity:z.number(),before:balance,after:balance,reason:z.string(),actor:z.string().nullable(),
  reference:z.string().nullable(),createdAt:z.string(),product:z.object({name:z.string(),sku:z.string()})});
const reservation = z.object({id:z.uuid(),held:z.number(),backordered:z.number(),holdStatus:z.string(),expiresAt:z.string().nullable(),
  releasedAt:z.string().nullable(),convertedAt:z.string().nullable(),order:z.object({number:z.string(),placedAt:z.string()}),
  product:z.object({name:z.string(),sku:z.string()})});
const paged = <T extends z.ZodType>(row:T) => z.object({items:z.array(row),total:z.number(),limit:z.number(),page:z.number()});
const summary = z.object({units:z.array(balance.extend({unit:z.string(),products:z.number()})),lowStock:z.number(),outOfStock:z.number(),activeReservations:z.number()});
const orderMetrics = z.object({counts:z.array(z.object({status:z.string(),count:z.number()})),placedToday:z.number(),orderValue:z.string(),collected:z.string(),outstanding:z.string(),cancelledValue:z.string(),inventory:summary});
const box = "space-y-3 rounded-xl border border-border bg-background p-4";
const input = "rounded-md border border-border bg-background px-3 py-2 text-sm";
const label = (v:string)=>v.replaceAll("_"," ").toLowerCase();
const time = (v:string|null)=>v?new Date(v).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"}):"—";
const tabs = {stock:"Stock overview",low:"Low stock",reservations:"Reservations",movements:"Inventory movements"};
type Stock=z.output<typeof stock>;

export function OrderMetrics() {
  const query=useQuery({queryKey:["admin","orders","summary"],retry:false,queryFn:async({signal})=>
    (await orderRequest(()=>getApiData("/admin/orders/summary",orderMetrics,signal))).data});
  if(query.isPending)return <p role="status">Loading order metrics…</p>;
  if(!query.data)return <p role="alert">Order metrics could not be loaded. <Button onClick={()=>void query.refetch()}>Retry</Button></p>;
  const data=query.data;
  const rows=[
    ["Total orders",data.counts.reduce((sum,x)=>sum+x.count,0)],["Placed today",data.placedToday],
    ...["PENDING_PAYMENT","PLACED","CONFIRMED","PROCESSING","COMPLETED","REJECTED","CANCELLED","EXPIRED"].map(status=>[label(status),data.counts.find(x=>x.status===status)?.count??0]),
    ["Open order value",rupees(data.orderValue)],["Verified collected",rupees(data.collected)],["Outstanding",rupees(data.outstanding)],
    ["Closed order value",rupees(data.cancelledValue)],["Low-stock products",data.inventory.lowStock],
    ["Out of stock",data.inventory.outOfStock],["Active reservations",data.inventory.activeReservations],
  ];
  return <section className="space-y-3"><h2 className="text-xl font-bold">Orders and inventory</h2><dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
    {rows.map(([name,value])=><div className="rounded border p-3" key={name}><dt className="text-sm capitalize">{name}</dt><dd className="text-lg font-bold">{value}</dd></div>)}
  </dl></section>;
}

function Adjust({row,close,saved}: {row:Stock;close:()=>void;saved:()=>void}) {
  const client=useQueryClient();
  const form=useForm({defaultValues:{type:"ADD",quantity:0,reason:"",reference:"",remarks:""}});
  const mutation=useMutation({mutationFn:async (value:unknown)=>
    orderRequest(()=>mutateApiData("/admin/inventory/"+row.id+"/adjustments","POST",value,balance)),
    onSuccess:()=>{void client.invalidateQueries();saved();}});
  return <form className={box} onSubmit={form.handleSubmit(values=>{
    if(window.confirm("Save this inventory adjustment?")) mutation.mutate({...values,reference:values.reference||undefined,remarks:values.remarks||undefined});
  })}>
    <h2 className="font-bold">Adjust {row.name}</h2>
    <p className="text-sm">On hand {row.onHand} · Available {row.available} · Reserved {row.reserved} · Allocated {row.allocated}</p>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1 text-sm">Operation<select className={input} {...form.register("type")}>
        <option value="ADD">Add stock</option><option value="REMOVE">Remove stock</option><option value="CORRECT">Correct on-hand quantity</option><option value="THRESHOLD">Update threshold</option></select></label>
      <label className="grid gap-1 text-sm">Quantity<input className={input} type="number" min={0} max={100000000} required {...form.register("quantity",{valueAsNumber:true})}/></label>
      <label className="grid gap-1 text-sm">Reason<input className={input} required maxLength={250} {...form.register("reason")}/></label>
      <label className="grid gap-1 text-sm">Reference<input className={input} maxLength={100} {...form.register("reference")}/></label>
      <label className="grid gap-1 text-sm">Remarks<input className={input} maxLength={500} {...form.register("remarks")}/></label>
    </div>
    {mutation.error && <p role="alert" className="text-sm text-destructive">{mutation.error.message}</p>}
    <Button type="submit" disabled={mutation.isPending}>Save adjustment</Button> <Button variant="secondary" onClick={close}>Cancel</Button>
  </form>;
}

export function InventoryPage() {
  const [tab,setTab]=useState<keyof typeof tabs>("stock");
  const [page,setPage]=useState(1);
  const [filters,setFilters]=useState({search:"",status:"",category:"",brand:"",product:"",actor:"",reference:"",from:"",to:"",sort:"newest"});
  const [adjusting,setAdjusting]=useState<Stock>();
  const [notice,setNotice]=useState("");
  const categories=useQuery({queryKey:["inventory","categories"],queryFn:async()=> (await getApiData("/categories?limit=100",
    z.object({items:z.array(z.object({id:z.uuid(),name:z.string()}))}))).data.items});
  const brands=useQuery({queryKey:["inventory","brands"],queryFn:async()=> (await getApiData("/brands?limit=100",
    z.object({items:z.array(z.object({id:z.uuid(),name:z.string()}))}))).data.items});
  const info=useQuery({queryKey:["inventory","summary"],retry:false,queryFn:async({signal})=>
    (await orderRequest(()=>getApiData("/admin/inventory/summary",summary,signal))).data});
  const stockTab=tab==="stock"||tab==="low";
  const params=new URLSearchParams({page:String(page)});
  for(const [key,value] of Object.entries(filters)) if(value && (stockTab?["search","status","category","brand","sort"].includes(key):
    tab==="reservations"?["status","product"].includes(key):["status","product","actor","reference","from","to"].includes(key)))params.set(key,value);
  const url="/admin/inventory"+(tab==="stock"?"":"/"+(tab==="low"?"low-stock":tab))+"?"+params;
  const query=useQuery({queryKey:["inventory",url],retry:false,queryFn:async({signal})=>await orderRequest(async()=>{
    if(stockTab)return {type:"stock" as const,...(await getApiData(url,paged(stock),signal)).data};
    if(tab==="reservations")return {type:"reservations" as const,...(await getApiData(url,paged(reservation),signal)).data};
    return {type:"movements" as const,...(await getApiData(url,paged(movement),signal)).data};
  })});
  const change=(key:keyof typeof filters,value:string)=>{setPage(1);setFilters({...filters,[key]:value});};
  const statusChoices=stockTab?["LOW","OUT","BACKORDER"]:tab==="reservations"?["ACTIVE","CONVERTED","RELEASED","EXPIRED"]:
    ["OPENING_STOCK","STOCK_IN","STOCK_OUT","STOCK_ADJUSTMENT","RESERVATION","ALLOCATION","RESERVATION_RELEASE","ALLOCATION_RELEASE","RESERVATION_EXPIRATION"];
  return <div className="space-y-4">
    {info.data && <div className={box}><h2 className="font-bold">Tracked balances by unit</h2>
      <p className="text-sm">{info.data.lowStock} low stock · {info.data.outOfStock} out of stock · {info.data.activeReservations} active reservations</p>
      {info.data.units.map(row=><p className="text-sm" key={row.unit}>{row.unit} · {row.products} products · {row.onHand} on hand · {row.available} available · {row.reserved} reserved · {row.allocated} allocated · {row.backordered} backordered</p>)}</div>}
    <nav aria-label="Inventory sections" className="flex flex-wrap gap-2">{Object.entries(tabs).map(([key,name])=>
      <Button key={key} variant={tab===key?"default":"secondary"} onClick={()=>{setTab(key as keyof typeof tabs);setPage(1);setFilters({...filters,status:""});}}>{name}</Button>)}</nav>
    <div className={box+" flex flex-wrap items-end gap-3"}>
      {stockTab&&<><label className="grid gap-1 text-sm">Search<input className={input} value={filters.search} onChange={e=>change("search",e.target.value)} placeholder="Product, SKU or MPN"/></label>
        {([["brand",brands.data],["category",categories.data]] as const).map(([key,items])=><label key={key} className="grid gap-1 text-sm capitalize">{key}
          <select className={input} value={filters[key]} onChange={e=>change(key,e.target.value)}><option value="">All</option>{items?.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>)}
        <label className="grid gap-1 text-sm">Sort<select className={input} value={filters.sort} onChange={e=>change("sort",e.target.value)}><option value="newest">Recently updated</option><option value="name">Name</option><option value="stock">Lowest available</option></select></label></>}
      <label className="grid gap-1 text-sm">{tab==="movements"?"Movement type":"Status"}<select className={input} value={filters.status} onChange={e=>change("status",e.target.value)}>
        <option value="">All</option>{statusChoices.map(value=><option key={value} value={value}>{label(value)}</option>)}</select></label>
      {!stockTab&&<label className="grid gap-1 text-sm">Product ID<input className={input} value={filters.product} onChange={e=>change("product",e.target.value)}/></label>}
      {tab==="movements"&&(["actor","reference","from","to"] as const).map(key=><label key={key} className="grid gap-1 text-sm capitalize">{key}
        <input type={key==="from"||key==="to"?"date":"text"} className={input} value={filters[key]} onChange={e=>change(key,e.target.value)}/></label>)}
    </div>
    {adjusting&&<Adjust row={adjusting} close={()=>setAdjusting(undefined)} saved={()=>{setAdjusting(undefined);setNotice("Stock adjustment saved.");}}/>}
    {notice&&<p role="status" className={box}>{notice}</p>}
    {query.isPending&&<p role="status" className={box}>Loading inventory…</p>}
    {query.isError&&<p role="alert" className={box}>{query.error.message} <Button onClick={()=>void query.refetch()}>Retry</Button></p>}
    {query.data&&!query.data.items.length&&<p className={box}>No records match the current filters.</p>}
    {query.data?.type==="stock"&&query.data.items.map(row=><article className={box+" flex flex-wrap items-center gap-4"} key={row.id}>
      <ProductImage url={row.images[0]?.url} className="size-14"/><div className="min-w-52 flex-1"><strong>{row.name}</strong><p className="text-xs">{row.sku} · {row.mpn} · {row.brand?.name} · {row.subcategory?.category.name}</p><Availability status={row.availability}/></div>
      <div className="text-sm"><p>{row.unit} · {row.onHand} on hand · {row.available} available</p><p>{row.reserved} reserved · {row.allocated} allocated · {row.backordered} backordered</p><p>Threshold {row.lowStock} · Updated {time(row.updatedAt)}</p><p>Last stock movement {time(row.lastMovement)}</p></div>
      <Button disabled={!row.trackStock} onClick={()=>setAdjusting(row)}>Adjust stock</Button>
      <Button variant="ghost" onClick={()=>{setTab("movements");setPage(1);setFilters({...filters,product:row.id,status:""});}}>Movements</Button>
    </article>)}
    {query.data?.type==="reservations"&&query.data.items.map(row=><article className={box} key={row.id}>
      <strong>{row.product.name} · {row.product.sku}</strong><p className="text-sm">{row.order.number} · {label(row.holdStatus)} · {row.held} held · {row.backordered} backordered</p>
      <p className="text-sm">Created {time(row.order.placedAt)} · Deadline {time(row.expiresAt)} · Released {time(row.releasedAt)} · Allocated {time(row.convertedAt)}</p>
    </article>)}
    {query.data?.type==="movements"&&query.data.items.map(row=><article className={box} key={row.id}>
      <strong>{row.product.name} · {row.product.sku}</strong><p className="text-sm">{time(row.createdAt)} · {label(row.type)} · {row.quantity} units</p>
      <p className="text-sm">On hand {row.before.onHand} → {row.after.onHand} · Available {row.before.available} → {row.after.available} · Reserved {row.before.reserved} → {row.after.reserved} · Allocated {row.before.allocated} → {row.after.allocated}</p>
      <p className="text-sm">{row.reason}{row.reference&&" · "+row.reference} · {row.actor??"System"}</p>
    </article>)}
    {query.data&&<div className="flex items-center gap-3 text-sm"><Button variant="secondary" disabled={page===1} onClick={()=>setPage(page-1)}>Previous</Button>
      Page {page} <Button variant="secondary" disabled={page*query.data.limit>=query.data.total} onClick={()=>setPage(page+1)}>Next</Button></div>}
  </div>;
}
