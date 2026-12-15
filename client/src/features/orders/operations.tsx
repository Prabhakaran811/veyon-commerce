"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useMutation,useQuery,useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { assetUrl,rupees } from "@/features/products/model";
import { getApiData,mutateApiData } from "@/services/api";
import { orderRequest } from "./views";

const object=z.record(z.string(),z.unknown());
const cod=z.object({id:z.string(),amount:z.string(),status:z.string(),provider:z.string(),reference:z.string(),createdAt:z.string(),order:z.object({number:z.string()}).optional()});
const operations=z.object({actions:z.array(z.string()),operations:object,activity:z.array(z.object({action:z.string(),actor:z.string(),createdAt:z.string(),payload:object})),collections:z.array(cod)});
const panel="space-y-4 rounded-xl border border-border bg-background p-5";
const input="w-full rounded border border-border bg-background p-2 text-sm";
const names:Record<string,string>={confirm:"Confirm order",reject:"Reject order",process:"Start processing","start-packing":"Start packing","complete-packing":"Complete packing",ship:"Record dispatch or pickup","out-for-delivery":"Out for delivery",deliver:"Confirm delivery or handover",cancel:"Cancel order",complete:"Complete order","delivery-failed":"Record failed delivery","retry-delivery":"Schedule retry","return-to-origin":"Return to origin","return-received":"Confirm physical return","inspect-return":"Inspect returned stock",notes:"Add note",collection:"Record COD collection"};
type Control=[string,string,string?,boolean?];
const fields:Record<string,Control[]>={
  confirm:[["remarks","Internal remarks"]],process:[["expectedDispatch","Expected dispatch","date"],["remarks","Internal remarks"]],
  reject:[["reason","Customer-visible reason","text",true],["remarks","Internal remarks"]],
  cancel:[["reason","Customer-visible reason","text",true],["remarks","Internal remarks"]],
  "start-packing":[["remarks","Packing remarks"]],
  "complete-packing":[["count","Package count","number",true],["weight","Total weight (kg)","text",true],["dimensions","Dimensions","text",true],["preparedBy","Prepared by","text",true],["checkedBy","Checked by","text",true],["remarks","Packing instructions"]],
  ship:[["method","Delivery method","select:COURIER,TRANSPORT,OWN_VEHICLE,DIRECT,PICKUP",true],["carrier","Courier or transport provider"],["tracking","Tracking number"],["consignment","Consignment or LR number"],["date","Dispatch or pickup preparation time","datetime-local",true],["expected","Estimated delivery date","date"],["count","Package count","number",true],["weight","Weight (kg)","text",true],["remarks","Shipment remarks"]],
  deliver:[["date","Actual delivery time","datetime-local",true],["recipient","Recipient name"],["reference","Delivery confirmation reference"],["remarks","Delivery remarks"]],
  "out-for-delivery":[["remarks","Internal remarks"]],
  "tracking-event":[["stage","Shipment milestone","select:PICKED_UP,IN_TRANSIT,REACHED_DESTINATION,RETURN_IN_TRANSIT",true],
    ["date","Actual event time","datetime-local",true],["source","Source","select:MANUAL,COURIER_WEBSITE",true],
    ["location","Facility or location"],["city","City"],["state","State"],["reference","Courier reference"],
    ["description","Customer-visible update","text",true],["remarks","Internal remarks"]],
  "delivery-failed":[["reason","Failure reason","select:Customer unavailable,Customer refused delivery,Incorrect address,Customer unable to pay,Damaged package,Courier issue,Other",true],["date","Actual failure time","datetime-local",true],["remarks","Courier remarks"]],
  "retry-delivery":[["date","Next attempt date","date",true],["remarks","Internal remarks"]],
  "return-to-origin":[["reason","Return reason","text",true],["remarks","Internal remarks"]],
  "return-received":[["date","Received time","datetime-local",true],["remarks","Internal remarks"]],
  "inspect-return":[["remarks","Inspection remarks"]],
  notes:[["text","Note","text",true],["customerVisible","Show in customer timeline","checkbox"]],
  collection:[["amount","Amount received (₹)","text",true],["date","Collection time","datetime-local",true],["method","Collection method","select:COURIER,EMPLOYEE,DIRECT,PICKUP,OTHER",true],["provider","Collector or provider","text",true],["reference","Collection reference","text",true],["courierReference","Courier reference"],["remarks","Evidence review remarks"]],
};
names["tracking-event"]="Record tracking event";
fields.ship.push(["pickupHours","Pickup operating hours"],["pickupInstructions","Customer pickup instructions"]);
const dateTime=(date:string)=>new Date(date).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"});
const nice=(value:string)=>value.replaceAll("_"," ").toLowerCase();
function Fields({controls}:{controls:Control[]}){
  return <div className="grid gap-3 sm:grid-cols-2">{controls.map(([key,label,type="text",required])=><label className="grid gap-1 text-sm" key={key}>{label}
    {type.startsWith("select:")?<select className={input} name={key} required={required}>{type.slice(7).split(",").map(option=><option key={option} value={option}>{nice(option)}</option>)}</select>:
      <input className={type==="checkbox"?"w-4":input} name={key} type={type} required={required} min={type==="number"?0:undefined} maxLength={500}/>}
  </label>)}</div>;
}
function readFields(form:FormData, controls:Control[]){
  return Object.fromEntries(controls.flatMap<[string, string | number | boolean]>(([key,,type])=>{
    const value=String(form.get(key)??"");
    if(type==="checkbox")return [[key,value==="on"]];
    if(!value)return [];
    return [[key,type==="datetime-local"?new Date(value).toISOString():type==="number"?Number(value):value]];
  }));
}
function useAdminWrite(){
  const client=useQueryClient();
  return useMutation({mutationFn:async (request:{url:string;body:unknown})=>orderRequest(()=>mutateApiData(request.url,"POST",request.body,z.unknown())),
    onSuccess:()=>{void client.invalidateQueries();}});
}
export function AdminOrderOperations({ number, delivered, isCod, orderItems }: {
  number:string;delivered:boolean;isCod:boolean;orderItems:{id:string;name:string;quantity:number}[];
}){
  const [selected,select]=useState("");
  const [attempt,setAttempt]=useState<{fingerprint:string,key:string}>();
  const [notice,setNotice]=useState("");
  const url="/admin/orders/"+number;
  const query=useQuery({queryKey:["orders","operations",number],retry:false,queryFn:async({signal})=>
    (await orderRequest(()=>getApiData(url+"/operations",operations,signal))).data});
  const mutation=useAdminWrite();
  function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();setNotice("");
    const form=new FormData(event.currentTarget);
    const value:Record<string,unknown>=readFields(form,fields[selected]??[]);
    if(selected==="inspect-return")value.items=orderItems.map(item=>({id:item.id,sellable:Number(form.get("sellable-"+item.id)),damaged:Number(form.get("damaged-"+item.id)),pending:Number(form.get("pending-"+item.id))}));
    if(["cancel","reject","ship","inspect-return","collection"].includes(selected)&&!window.confirm("Apply "+names[selected].toLowerCase()+"?"))return;
    const fingerprint=JSON.stringify([selected,value]);
    const key=attempt?.fingerprint===fingerprint?attempt.key:crypto.randomUUID();
    setAttempt({fingerprint,key});
    mutation.mutate({url:url+"/"+(selected==="collection"?"collections":selected),body:selected==="collection"?value:{key,value}},
      {onSuccess:()=>{select("");setAttempt(undefined);setNotice("Order activity saved.");}});
  }
  if(query.isPending)return <p role="status" className={panel}>Loading order actions…</p>;
  if(!query.data)return <div className={panel} role="alert">{query.error?.message} <Button onClick={()=>void query.refetch()}>Retry</Button></div>;
  const data=query.data, choices=[...data.actions,...(delivered&&isCod?["collection"]:[])];
  const shipment=object.safeParse(data.operations.shipment).data;
  return <section className={panel}>
    <h2 className="text-xl font-bold">Order operations</h2>
    <div className="flex flex-wrap gap-2">{choices.map(action=><Button key={action} size="sm" variant={selected===action?"default":"secondary"} onClick={()=>{select(action);mutation.reset();}}>{names[action]??action}</Button>)}</div>
    {Boolean(data.operations.packing)&&<div className="flex flex-wrap gap-3 text-sm text-primary">
      <a href={assetUrl(url+"/packing-slip")} target="_blank" rel="noreferrer">Preview or print packing slip</a>
      <a href={assetUrl(url+"/packing-slip?download=1")}>Download PDF</a>
      {shipment&&shipment.method!=="PICKUP"&&<a href={assetUrl(url+"/shipping-label")} target="_blank" rel="noreferrer">Print shipping label</a>}
    </div>}
    {selected&&<form className="space-y-3 rounded border p-3" key={selected} onSubmit={submit}>
      <h3 className="font-semibold">{names[selected]}</h3>
      <Fields controls={fields[selected]??[]}/>
      {selected==="inspect-return"&&orderItems.map(item=><fieldset key={item.id} className="grid gap-2 sm:grid-cols-3">
        <legend>{item.name} · {item.quantity} shipped</legend>
        {["sellable","damaged","pending"].map(type=><label className="text-sm capitalize" key={type}>{type}<input className={input} min={0} max={item.quantity} type="number" defaultValue={0} name={type+"-"+item.id} required/></label>)}
      </fieldset>)}
      <Button type="submit" disabled={mutation.isPending}>Save action</Button>
    </form>}
    {mutation.error&&<p role="alert" className="text-sm text-destructive">{mutation.error.message}</p>}
    {notice&&<p role="status">{notice}</p>}
    {data.collections.length>0&&<div className="space-y-2"><h3 className="font-semibold">COD collections</h3>
      {data.collections.map(c=><p key={c.id} className="text-sm">{c.reference} · {rupees(c.amount)} · {nice(c.status)}</p>)}
      <Link className="text-sm text-primary" href="/admin/payments/collections">Open payment verification</Link></div>}
    <h3 className="font-semibold">Administrative activity</h3>
    {data.activity.map((activity,index)=><div key={index} className="border-b pb-2 text-sm"><strong>{names[activity.action]??activity.action}</strong> · {dateTime(activity.createdAt)}
      {activity.action==="tracking-event"&&<p>{[activity.payload.stage,activity.payload.description,activity.payload.location].filter(value=>typeof value==="string").join(" · ")}</p>}
      <p className="text-muted-foreground">Administrator {activity.actor}</p>
      {typeof (activity.payload.text??activity.payload.remarks??activity.payload.reason)==="string"&&<p>{String(activity.payload.text??activity.payload.remarks??activity.payload.reason)}</p>}
    </div>)}
  </section>;
}

const settlement=z.object({id:z.string(),reference:z.string(),provider:z.string(),gross:z.string(),net:z.string(),deductions:z.string(),verifiedAt:z.string().nullable()});
const overview=z.object({items:z.array(object),total:z.number(),summary:object.optional()});
const paged=<T extends z.ZodType>(schema:T)=>z.object({items:z.array(schema),total:z.number()});
export function CodPayments({ tab }:{tab:"collections"|"settlements"|"reconciliation"}){
  const [page,setPage]=useState(1);
  const [filters,setFilters]=useState({search:"",provider:"",status:"",from:"",to:""});
  const [key,setKey]=useState<string>();
  const [decision,setDecision]=useState<{id:string;action:string}>();
  const mutation=useAdminWrite();
  const params=new URLSearchParams({page:String(page),limit:"30"});
  Object.entries(filters).forEach(([key,value])=>{if(value)params.set(key,value);});
  const base="/admin/payments/"+tab;
  const query=useQuery({queryKey:["payments",base,params.toString()],retry:false,queryFn:async({signal})=>await orderRequest(async()=>{
    if(tab==="collections")return {tab,...(await getApiData(base+"?"+params,paged(cod),signal)).data};
    if(tab==="settlements")return {tab,...(await getApiData(base+"?"+params,paged(settlement),signal)).data};
    return {tab,...(await getApiData(base+"?"+params,overview,signal)).data};
  })});
  const options=tab==="settlements"?["VERIFIED","RECORDED"]:["RECORDED","VERIFIED","REJECTED","REVERSED"];
  return <div className="space-y-4">
    <nav className="flex flex-wrap gap-4 text-sm font-semibold text-primary">
      <Link href="/admin/payments/collections">COD collections</Link><Link href="/admin/payments/settlements">Settlements</Link><Link href="/admin/payments/reconciliation">Reconciliation</Link>
    </nav>
    <div className={panel}><div className="grid gap-3 sm:grid-cols-3">
      {(["search","provider","from","to"] as const).map(field=><label key={field} className="text-sm capitalize">{field}
      <input className={input} type={field==="from"||field==="to"?"date":"text"} value={filters[field]} onChange={e=>{setPage(1);setFilters({...filters,[field]:e.target.value});}}/></label>)}
      <label className="text-sm">Record status<select className={input} value={filters.status} onChange={e=>{setPage(1);setFilters({...filters,status:e.target.value});}}>
        <option value="">All</option>{options.map(value=><option key={value} value={value}>{nice(value)}</option>)}</select></label>
    </div>{tab!=="reconciliation"&&<div className="flex gap-4 text-sm text-primary">
      {["csv","xlsx"].map(format=><a key={format} href={assetUrl(base+"/export?"+params+"&format="+format)}>Export {format.toUpperCase()}</a>)}</div>}</div>
    {tab==="settlements"&&<details className={panel}><summary className="font-semibold">Record settlement</summary>
      <form className="mt-3 space-y-3" onSubmit={event=>{
        event.preventDefault();
        const data=new FormData(event.currentTarget);
        const current=key??crypto.randomUUID();setKey(current);
        const entries=String(data.get("allocations")).trim().split(/\r?\n/).map(line=>{const [id,gross,deductions="0"]=line.split(",").map(part=>part.trim());return {id,gross,deductions};});
        mutation.mutate({url:base,body:{key:current,provider:String(data.get("provider")),reference:String(data.get("reference")),date:new Date(String(data.get("date"))).toISOString(),
          bankReference:String(data.get("bankReference")||"")||undefined,items:entries}}, {onSuccess:()=>setKey(undefined)});
      }}>
        <Fields controls={[["provider","Collection provider","text",true],["reference","Settlement reference","text",true],["date","Receipt date and time","datetime-local",true],["bankReference","Bank or cash handover reference"]]}/>
        <label className="grid gap-1 text-sm">One collection allocation per line, using collection ID, gross amount, deductions<textarea name="allocations" className={input} required rows={4}/></label>
        <Button type="submit" disabled={mutation.isPending}>Record settlement</Button>
      </form>
    </details>}
    {query.isPending&&<p role="status">Loading payment records…</p>}
    {query.isError&&<p role="alert">{query.error.message} <Button onClick={()=>void query.refetch()}>Retry</Button></p>}
    {query.data?.tab==="collections"&&query.data.items.map(c=><article key={c.id} className={panel}><strong>{c.order?.number} · {rupees(c.amount)}</strong>
      <p className="text-sm">{c.provider} · {c.reference} · {nice(c.status)} · {dateTime(c.createdAt)}</p><p className="text-xs">Collection ID {c.id}</p>
      {(c.status==="RECORDED"?["verify","reject"]:c.status==="VERIFIED"?["reverse"]:[]).map(action=><Button variant="secondary" size="sm" key={action}
        onClick={()=>setDecision({id:c.id,action})}>{action}</Button>)}
    </article>)}
    {decision&&<form className={panel} onSubmit={event=>{
      event.preventDefault();const reason=String(new FormData(event.currentTarget).get("reason"));
      mutation.mutate({url:"/admin/payments/collections/"+decision.id+"/"+decision.action,body:{reason,confirmed:true}},{onSuccess:()=>setDecision(undefined)});
    }}><h3 className="font-semibold capitalize">{decision.action} collection</h3><Fields controls={[["reason","Verification reference or reason","text",true]]}/>
      <Button type="submit" disabled={mutation.isPending}>Confirm</Button> <Button variant="secondary" onClick={()=>setDecision(undefined)}>Cancel</Button>
    </form>}
    {query.data?.tab==="settlements"&&query.data.items.map(s=><article key={s.id} className={panel}><strong>{s.reference} · {s.provider}</strong>
      <p className="text-sm">Gross {rupees(s.gross)} · Deductions {rupees(s.deductions)} · Net {rupees(s.net)}</p>
      {s.verifiedAt?<p>Verified {dateTime(s.verifiedAt)}</p>:<Button disabled={mutation.isPending} onClick={()=>{
        if(window.confirm("Confirm the business received this settlement?"))mutation.mutate({url:base+"/"+s.id+"/verify",body:{confirmed:true}});
      }}>Verify receipt</Button>}</article>)}
    {query.data?.tab==="reconciliation"&&<>
      <div className="grid gap-3 sm:grid-cols-3">{Object.entries(query.data.summary??{}).map(([name,value])=><div key={name} className={panel}>
        <p className="text-sm capitalize">{name.replace(/([A-Z])/g," $1")}</p><strong>{typeof value==="string"?rupees(value):""}</strong></div>)}</div>
      {query.data.items.map((r,index)=><article key={index} className={panel}><strong>{String(r.number)} · {String(r.customer)}</strong>
        <p className="text-sm">Payable {rupees(String(r.payable))} · Verified {rupees(String(r.paid))} · Outstanding {rupees(String(r.outstanding))}</p>
        <p className="text-sm">Received {rupees(String(r.net))} · Deductions {rupees(String(r.deductions))} · Pending settlement {rupees(String(r.pending))}</p>
        {(r.fulfillment==="DELIVERED"&&!r.collectionCount||Number(r.unverified)>0)&&<p className="text-sm text-destructive">{r.collectionCount?"Collection awaits verification.":"Delivered without a collection record."}</p>}
      </article>)}
    </>}
    {!!query.data&&!query.data.items.length&&<p>No payment records match these filters.</p>}
    {mutation.error&&<p role="alert" className="text-destructive">{mutation.error.message}</p>}
    {mutation.isSuccess&&<p role="status">Payment activity saved.</p>}
    {query.data&&<div className="flex items-center gap-2"><Button variant="secondary" disabled={page===1} onClick={()=>setPage(page-1)}>Previous</Button>
      <span>Page {page}</span><Button variant="secondary" disabled={page*30>=query.data.total} onClick={()=>setPage(page+1)}>Next</Button></div>}
  </div>;
}
