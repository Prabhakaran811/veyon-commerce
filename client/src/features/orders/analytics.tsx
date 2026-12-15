"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { getApiData } from "@/services/api";
import { rupees } from "@/features/products/model";
import { Button } from "@/components/ui/button";
import { orderRequest } from "./views";

const model=z.object({
  rows:z.array(z.object({period:z.string(),orders:z.number(),value:z.string(),cancelled:z.number()})),
  statuses:z.array(z.object({status:z.string(),fulfillment:z.string(),count:z.number()})),
  collections:z.array(z.object({period:z.string(),collected:z.string()})),received:z.string(),deductions:z.string(),
});
const date=(d:Date)=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Kolkata",dateStyle:"short"}).format(d);
const offset=(days:number)=>date(new Date(Date.now()+days*86400000));
const panel="space-y-3 rounded-xl border border-border bg-background p-4";
const field="rounded border border-border bg-background p-2 text-sm";
function Chart({ title, rows, monetary=false }:{title:string;rows:{label:string;value:number}[];monetary?:boolean}){
  const maximum=Math.max(...rows.map(row=>row.value),1);
  return <section className={panel}><h3 className="font-semibold">{title}</h3>
    {rows.length?<ul className="max-h-56 space-y-2 overflow-auto">{rows.map(row=><li key={row.label} className="grid grid-cols-[5.8rem_1fr_auto] items-center gap-2 text-xs">
      <span>{row.label}</span><span aria-hidden="true" className="h-2 rounded bg-muted"><span className="block h-full rounded bg-primary" style={{width:row.value/maximum*100+"%"}}/></span>
      <strong>{monetary?rupees(row.value.toFixed(2)):row.value}</strong>
    </li>)}</ul>:<p className="text-sm text-muted-foreground">No activity in this range.</p>}
  </section>;
}
export function OrderAnalytics(){
  const [range,setRange]=useState({from:offset(-6),to:offset(0)});
  const [group,setGroup]=useState("day");
  const query=useQuery({queryKey:["orders","analytics",range,group],enabled:Boolean(range.from&&range.to),retry:false,queryFn:async({signal})=>
    (await orderRequest(()=>getApiData("/admin/orders/analytics?"+new URLSearchParams({...range,group}),model,signal))).data});
  const data=query.data;
  function select(preset:string){
    const today=offset(0);
    if(preset==="today")setRange({from:today,to:today});
    if(preset==="yesterday")setRange({from:offset(-1),to:offset(-1)});
    if(preset==="week")setRange({from:offset(-6),to:today});
    if(preset==="month")setRange({from:offset(-29),to:today});
    if(preset==="thisMonth")setRange({from:today.slice(0,8)+"01",to:today});
    if(preset==="lastMonth"){
      const first=new Date(today.slice(0,8)+"01T00:00:00+05:30");const end=date(new Date(first.getTime()-86400000));
      setRange({from:end.slice(0,8)+"01",to:end});
    }
  }
  return <section className="space-y-3">
    <h2 className="text-xl font-bold">Order and COD activity</h2>
    <div className={panel+" flex flex-wrap items-end gap-3"}>
      <label className="grid gap-1 text-sm">Range<select defaultValue="week" className={field} onChange={e=>select(e.target.value)}>
        <option value="today">Today</option><option value="yesterday">Yesterday</option><option value="week">Last 7 days</option><option value="month">Last 30 days</option><option value="thisMonth">This month</option><option value="lastMonth">Last month</option><option value="custom">Custom</option>
      </select></label>
      {(["from","to"] as const).map(name=><label className="grid gap-1 text-sm capitalize" key={name}>{name}
        <input className={field} type="date" value={range[name]} onChange={e=>setRange({...range,[name]:e.target.value})}/></label>)}
      <label className="grid gap-1 text-sm">Group by<select className={field} value={group} onChange={e=>setGroup(e.target.value)}>
        <option value="day">Day</option><option value="week">Week</option><option value="month">Month</option></select></label>
    </div>
    {query.isPending&&<p role="status">Loading activity…</p>}
    {query.error&&<p role="alert">{query.error.message} <Button onClick={()=>void query.refetch()}>Retry</Button></p>}
    {data&&<>
      <p className="text-sm">Verified net received {rupees(data.received)} · Settlement deductions {rupees(data.deductions)}</p>
      <div className="grid gap-3 lg:grid-cols-2">
        <Chart title="Orders placed" rows={data.rows.map(r=>({label:r.period,value:r.orders}))}/>
        <Chart title="Active order value" rows={data.rows.map(r=>({label:r.period,value:Number(r.value)}))} monetary/>
        <Chart title="Verified customer COD collections" rows={data.collections.map(r=>({label:r.period,value:Number(r.collected)}))} monetary/>
        <Chart title="Cancelled and rejected orders" rows={data.rows.map(r=>({label:r.period,value:r.cancelled}))}/>
      </div>
      <dl className="grid gap-2 sm:grid-cols-3">{data.statuses.map(r=><div className={panel} key={r.status+r.fulfillment}>
        <dt className="text-xs capitalize">{r.status.toLowerCase().replaceAll("_"," ")} · {r.fulfillment.toLowerCase().replaceAll("_"," ")}</dt><dd className="font-bold">{r.count}</dd></div>)}</dl>
    </>}
  </section>;
}
