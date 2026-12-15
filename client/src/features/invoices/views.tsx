"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation,useQuery,useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { useSession } from "@/features/auth/use-session";
import { orderRequest } from "@/features/orders/views";
import { assetUrl,rupees } from "@/features/products/model";
import { getApiData,mutateApiData } from "@/services/api";

const box="space-y-3 rounded-xl border border-border bg-background p-5";
const field="rounded-md border border-border bg-background px-3 py-2 text-sm";
const type=z.enum(["B2B_TAX","B2C_TAX","BILL_OF_SUPPLY","COMMERCIAL"]);
const labels={B2B_TAX:"B2B tax invoice",B2C_TAX:"B2C tax invoice",BILL_OF_SUPPLY:"Bill of supply",COMMERCIAL:"Commercial invoice"};
const invoice=z.object({
  id:z.string(),number:z.string(),orderNumber:z.string(),type,issuedAt:z.string(),buyerName:z.string(),
  buyerGstin:z.string().nullable(),placeOfSupply:z.string(),subtotal:z.string(),tax:z.string(),total:z.string(),
  pdfStatus:z.enum(["PENDING","READY","FAILED"]),
});
const address=z.object({line1:z.string(),line2:z.string().nullable().optional(),city:z.string(),district:z.string().nullable().optional(),stateCode:z.string(),pinCode:z.string()});
const snapshot=z.object({
  type,buyerName:z.string(),buyerGstin:z.string().nullable(),buyerAddress:address,delivery:address,placeOfSupply:z.string(),
  seller:z.object({legalName:z.string(),gstin:z.string().nullable(),registeredAddress:address}),
  subtotal:z.string(),tax:z.string(),total:z.string(),
  items:z.array(z.object({name:z.string(),hsn:z.string().optional(),quantity:z.number(),taxable:z.string(),gst:z.string(),total:z.string()})),
  charges:z.array(z.object({name:z.string(),taxable:z.string(),gst:z.string()})),
});
type Snapshot=z.output<typeof snapshot>;
const preview=z.object({snapshot,revision:z.string()});
const list=z.object({items:z.array(invoice),total:z.number(),page:z.number(),limit:z.number()});
const activity=z.array(z.object({id:z.string(),action:z.string(),reason:z.string().nullable(),createdAt:z.string()}));
const reportRows=z.array(z.object({group:z.string(),subtotal:z.string(),tax:z.string(),quantity:z.number()}));
const summaryRows=z.array(z.object({type,count:z.number(),subtotal:z.string(),tax:z.string(),total:z.string()}));
const date=(value:string)=>new Date(value).toLocaleDateString("en-IN",{timeZone:"Asia/Kolkata",dateStyle:"medium"});
const addressLine=(value:z.output<typeof address>)=>[value.line1,value.line2,value.city,value.district,value.stateCode,value.pinCode].filter(Boolean).join(", ");
const read=<T,>(path:string,schema:z.ZodType<T>,signal?:AbortSignal,owner?:string)=>
  orderRequest(()=>getApiData(path,schema,signal,owner?{"X-VEYON-Account":owner}:undefined)).then(result=>result.data);
const write=<T,>(path:string,body:unknown,schema:z.ZodType<T>,method:"POST"|"PATCH"="POST")=>
  orderRequest(()=>mutateApiData(path,method,body,schema)).then(result=>result.data);

function SnapshotDetails({value}:{value:Snapshot}) {
  return <div className="space-y-3 text-sm">
    <div className="grid gap-3 sm:grid-cols-2">
      <div><p className="font-semibold">Seller</p><p>{value.seller.legalName}</p><p>{addressLine(value.seller.registeredAddress)}</p>{value.seller.gstin&&<p>GSTIN {value.seller.gstin}</p>}</div>
      <div><p className="font-semibold">Bill to</p><p>{value.buyerName}</p><p>{addressLine(value.buyerAddress)}</p>{value.buyerGstin&&<p>GSTIN {value.buyerGstin}</p>}</div>
    </div>
    <p><strong>Ship to</strong> {addressLine(value.delivery)} · Place of supply {value.placeOfSupply}</p>
    <div className="overflow-x-auto"><table className="w-full text-left">
      <thead><tr className="border-b"><th>Item</th><th>HSN</th><th>Qty</th><th>Value</th><th>GST</th><th>Total</th></tr></thead>
      <tbody>{value.items.map((item,index)=><tr className="border-b" key={index}>
        <td className="py-2 pr-2">{item.name}</td><td>{item.hsn}</td><td>{item.quantity}</td>
        <td>{rupees(item.taxable)}</td><td>{rupees(item.gst)}</td><td>{rupees(item.total)}</td>
      </tr>)}</tbody>
    </table></div>
    {value.charges.map(charge=><p key={charge.name}>{charge.name} {rupees(charge.taxable)} · GST {rupees(charge.gst)}</p>)}
    <p>Subtotal {rupees(value.subtotal)} · GST {rupees(value.tax)} · <strong>Total {rupees(value.total)}</strong></p>
  </div>;
}

export function OrderInvoice({number,owner,admin,orderStatus,fulfillment}:{number:string;owner:string;admin:boolean;orderStatus:string;fulfillment:string}) {
  const client=useQueryClient();
  const path=(admin?"/admin/orders/":"/orders/")+encodeURIComponent(number)+"/invoice";
  const key=["invoice",owner,path];
  const status=useQuery({queryKey:key,queryFn:({signal})=>read(path,invoice.nullable(),signal,owner),retry:false,gcTime:0,refetchInterval:30000});
  const draft=useMutation({mutationFn:()=>write(path+"/preview",{},preview)});
  const issue=useMutation({
    mutationFn:(revision:string)=>write(path+"/issue",{revision},invoice),
    onSuccess:value=>{client.setQueryData(key,value);draft.reset();},
  });
  if(!admin&&!status.data)return null;
  const issued=status.data;
  const readyToIssue=orderStatus==="PROCESSING"&&fulfillment==="PACKED";
  const afterDispatch=["SHIPPED","OUT_FOR_DELIVERY","DELIVERED","DELIVERY_FAILED","RETURN_TO_ORIGIN","RETURNED"].includes(fulfillment);
  const unavailable=afterDispatch
    ?"No invoice is recorded for this shipment. Ask your billing team to review the order and any existing invoice."
    :["CANCELLED","REJECTED","EXPIRED"].includes(orderStatus)
      ?"This order is closed and cannot enter the invoice issuance workflow."
      :"Pack the order to prepare an invoice.";
  return <section className={box}>
    <h2 className="font-bold">Invoice</h2>
    {status.error&&<p role="alert">{status.error.message}</p>}
    {issued&&<div className="flex flex-wrap items-center gap-3 text-sm">
      <strong>{issued.number}</strong><span>{labels[issued.type]} · {date(issued.issuedAt)}</span>
      {issued.pdfStatus==="READY"&&<Button asChild size="sm" variant="secondary"><a href={assetUrl((admin?"/admin/invoices/"+issued.id:path)+"/pdf")}>Download PDF</a></Button>}
      {issued.pdfStatus!=="READY"&&<span>PDF unavailable</span>}
      {admin&&<Link className="text-primary underline" href={"/admin/invoices/"+issued.id}>View invoice and activity</Link>}
    </div>}
    {admin&&!issued&&readyToIssue&&<Button type="button" variant="secondary" disabled={draft.isPending||status.isPending} onClick={()=>draft.mutate()}>Preview invoice</Button>}
    {admin&&status.isPending&&<p className="text-sm" role="status">Checking invoice status…</p>}
    {admin&&status.isSuccess&&!issued&&!readyToIssue&&<p className="text-sm">{unavailable}</p>}
    {draft.data&&!issued&&<div className="space-y-3 rounded border p-4">
      <h3 className="font-semibold">Draft {labels[draft.data.snapshot.type]}</h3>
      <SnapshotDetails value={draft.data.snapshot}/>
      <Button type="button" disabled={issue.isPending} onClick={()=>{
        if(window.confirm("Issue this invoice and assign its permanent number?")&&draft.data)issue.mutate(draft.data.revision);
      }}>{issue.isPending?"Issuing…":"Issue invoice"}</Button>
    </div>}
    {(issue.error||draft.error)&&<p role="alert" className="text-destructive">{(issue.error??draft.error)?.message}</p>}
  </section>;
}

export function InvoiceRegister({owner,admin=false}:{owner:string;admin?:boolean}) {
  const session=useSession();
  const [page,setPage]=useState(1),[search,setSearch]=useState(""),[from,setFrom]=useState(""),[to,setTo]=useState(""),[kind,setKind]=useState("");
  const [report,setReport]=useState("");
  const path=admin?"/admin/invoices":"/account/invoices";
  const params=new URLSearchParams();
  for(const [key,value] of Object.entries({search,from,to,type:kind}))if(value)params.set(key,value);
  const filter=params.toString();
  const listPath=path+"?"+new URLSearchParams({...Object.fromEntries(params),page:String(page)});
  const rows=useQuery({queryKey:["invoices",owner,listPath],enabled:session.data?.id===owner,retry:false,gcTime:0,
    queryFn:({signal})=>read(listPath,list,signal,owner)});
  const totals=useQuery({queryKey:["invoice-summary",owner,filter],enabled:admin&&session.data?.id===owner,retry:false,
    queryFn:({signal})=>read(path+"/summary?"+filter,summaryRows,signal,owner)});
  const reports=useQuery({queryKey:["invoice-reports",owner,report,filter],enabled:admin&&!!report&&session.data?.id===owner,retry:false,
    queryFn:({signal})=>read(path+"/reports/"+report+"?"+filter,reportRows,signal,owner)});
  const link=(value:string,format:string)=>assetUrl(value+"?"+new URLSearchParams({...Object.fromEntries(params),format}));
  if(session.isPending||(rows.isPending&&session.data?.id===owner))return <p role="status">Loading invoices…</p>;
  if(session.data?.id!==owner)return <p role="alert">Sign in to view invoices.</p>;
  return <div className="space-y-4">
    {admin&&<nav className="flex flex-wrap gap-4 text-sm font-semibold text-primary">
      <Link href="/admin/settings/invoice">Invoice settings</Link>
      <Link href="/admin/orders">Orders</Link>
    </nav>}
    <section className={box}><div className="flex flex-wrap gap-3">
      <label className="grid gap-1 text-sm">Search<input className={field} value={search} onChange={event=>{setSearch(event.target.value);setPage(1);}}/></label>
      <label className="grid gap-1 text-sm">From<input className={field} type="date" value={from} onChange={event=>{setFrom(event.target.value);setPage(1);}}/></label>
      <label className="grid gap-1 text-sm">To<input className={field} type="date" value={to} onChange={event=>{setTo(event.target.value);setPage(1);}}/></label>
      <label className="grid gap-1 text-sm">Type<select className={field} value={kind} onChange={event=>{setKind(event.target.value);setPage(1);}}>
        <option value="">All</option>{type.options.map(value=><option key={value} value={value}>{labels[value]}</option>)}
      </select></label>
    </div>{admin&&<div className="flex flex-wrap gap-4 text-sm text-primary">
      {["csv","xlsx"].map(format=><a key={format} href={link(path+"/export",format)}>Export register {format.toUpperCase()}</a>)}
    </div>}</section>
    {totals.data&&totals.data.length>0&&<section className={box}><h2 className="font-bold">Invoice summary</h2>
      {totals.data.map(row=><p key={row.type}>{labels[row.type]} · {row.count} issued · {rupees(row.total)} total · {rupees(row.tax)} GST</p>)}
    </section>}
    {rows.error&&<p role="alert">{rows.error.message}</p>}
    {rows.data?.items.length===0&&<p className={box}>No issued invoices match your filters.</p>}
    {rows.data?.items.map(row=><article className={box} key={row.id}>
      <div className="flex flex-wrap justify-between gap-2"><strong>{row.number}</strong><strong>{rupees(row.total)}</strong></div>
      <p className="text-sm">{labels[row.type]} · {date(row.issuedAt)} · {row.orderNumber}{admin&&" · "+row.buyerName}</p>
      <div className="flex flex-wrap gap-3 text-sm text-primary">
        {row.pdfStatus==="READY"?<a href={assetUrl((admin?path+"/"+row.id:"/orders/"+row.orderNumber+"/invoice")+"/pdf")}>Download PDF</a>:<span>PDF unavailable</span>}
        <Link href={admin?path+"/"+row.id:"/account/orders/"+row.orderNumber}>{admin?"Invoice details":"View order"}</Link>
      </div>
    </article>)}
    {rows.data&&rows.data.total>rows.data.limit&&<div className="flex items-center gap-3">
      <Button variant="secondary" disabled={page===1} onClick={()=>setPage(page-1)}>Previous</Button>
      Page {page}<Button variant="secondary" disabled={page*rows.data.limit>=rows.data.total} onClick={()=>setPage(page+1)}>Next</Button>
    </div>}
    {admin&&<section className={box}>
      <h2 className="font-bold">GST reports</h2>
      <label className="grid max-w-xs gap-1 text-sm">Report<select className={field} value={report} onChange={event=>setReport(event.target.value)}>
        <option value="">Select report</option><option value="gst-summary">GST rate summary</option><option value="hsn-summary">HSN summary</option><option value="state-summary">State summary</option>
      </select></label>
      {report&&<div className="flex gap-4 text-sm text-primary">{["csv","xlsx"].map(format=><a key={format} href={link(path+"/reports/"+report,format)}>Export {format.toUpperCase()}</a>)}</div>}
      {reports.error&&<p role="alert">{reports.error.message}</p>}
      {reports.data?.map(row=><p key={row.group}>{row.group} · Value {rupees(row.subtotal)} · GST {rupees(row.tax)}</p>)}
    </section>}
  </div>;
}

export function InvoiceDetails({id}:{id:string}) {
  const path="/admin/invoices/"+encodeURIComponent(id),client=useQueryClient();
  const row=useQuery({queryKey:["invoice",path],retry:false,queryFn:({signal})=>read(path,invoice.extend({snapshot}),signal)});
  const history=useQuery({queryKey:["invoice",path,"history"],retry:false,queryFn:({signal})=>read(path+"/history",activity,signal)});
  const [reason,setReason]=useState("");
  const correction=useMutation({mutationFn:()=>write(path+"/correction-request",{reason},z.unknown()),
    onSuccess:()=>{setReason("");void client.invalidateQueries({queryKey:["invoice",path,"history"]});}});
  const retry=useMutation({mutationFn:()=>write(path+"/retry-pdf",{},invoice),
    onSuccess:()=>void client.invalidateQueries({queryKey:["invoice",path]})});
  if(row.isPending)return <p role="status">Loading invoice…</p>;
  if(!row.data)return <p role="alert">{row.error?.message}</p>;
  return <div className="space-y-4">
    <section className={box}>
      <h2 className="text-xl font-bold">{row.data.number}</h2><p>{labels[row.data.type]} · {date(row.data.issuedAt)}</p>
      <SnapshotDetails value={row.data.snapshot}/>
      {row.data.pdfStatus==="READY"?<Button asChild><a href={assetUrl(path+"/pdf")}>Download PDF</a></Button>:
        <Button onClick={()=>retry.mutate()} disabled={retry.isPending}>Retry PDF storage</Button>}
      {retry.isError&&<p role="alert">{retry.error.message}</p>}
    </section>
    <section className={box}><h2 className="font-bold">Correction requests and activity</h2>
      <form className="grid gap-2" onSubmit={event=>{event.preventDefault();correction.mutate();}}>
        <label className="grid gap-1">Reason<textarea className={field} value={reason} onChange={event=>setReason(event.target.value)} minLength={5} maxLength={500} required/></label>
        <div><Button variant="secondary" disabled={correction.isPending}>Request correction</Button></div>
      </form>
      {correction.error&&<p role="alert">{correction.error.message}</p>}
      {history.data?.map(entry=><p className="text-sm" key={entry.id}>{date(entry.createdAt)} · {entry.action==="ISSUED"?"Invoice issued":"Correction requested"} {entry.reason}</p>)}
    </section>
  </div>;
}
