"use client";

import Link from "next/link";
import { useMutation,useQuery,useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { orderRequest } from "@/features/orders/views";
import { getApiData,mutateApiData } from "@/services/api";

const value=z.object({
  prefix:z.string(),start:z.number(),mode:z.enum(["MANUAL","DISPATCH"]),
  registration:z.enum(["REGULAR","COMPOSITION","UNREGISTERED"]),verifiedGstin:z.string().nullable(),
  eInvoice:z.enum(["UNREVIEWED","NOT_REQUIRED","REQUIRED"]),allowExempt:z.boolean(),
  signatory:z.string(),designation:z.string(),footer:z.string(),terms:z.string(),showPo:z.boolean(),showHsn:z.boolean(),showWords:z.boolean(),
});
const schema=z.object({version:z.number(),value});
const field="w-full rounded border border-border bg-background p-2";
const path="/admin/settings/invoice";
export function InvoiceSettings() {
  const client=useQueryClient(),key=["invoice-settings"];
  const query=useQuery({queryKey:key,retry:false,queryFn:({signal})=>orderRequest(()=>getApiData(path,schema,signal)).then(result=>result.data)});
  const save=useMutation({
    mutationFn:(body:z.output<typeof schema>)=>orderRequest(()=>mutateApiData(path,"PATCH",body,schema)).then(result=>result.data),
    onSuccess:data=>client.setQueryData(key,data),
  });
  if(query.isPending)return <p role="status">Loading invoice settings…</p>;
  if(!query.data)return <p role="alert">{query.error?.message}</p>;
  const {version,value}=query.data;
  return <form key={version} className="space-y-4 rounded-xl border border-border bg-background p-5" onSubmit={event=>{
    event.preventDefault();
    const data=new FormData(event.currentTarget),text=(name:string)=>String(data.get(name)??"").trim();
    const payload=schema.parse({version,value:{
      prefix:text("prefix"),start:Number(data.get("start")),mode:text("mode"),registration:text("registration"),
      verifiedGstin:text("verifiedGstin")||null,eInvoice:text("eInvoice"),allowExempt:data.has("allowExempt"),
      signatory:text("signatory"),designation:text("designation"),footer:text("footer"),terms:text("terms"),showPo:data.has("showPo"),
      showHsn:data.has("showHsn"),showWords:data.has("showWords"),
    }});
    save.mutate(payload);
  }}>
    <p className="text-sm">Seller identity and GSTIN come from <Link className="text-primary underline" href="/admin/commerce-settings">Commerce Settings</Link>. Confirm the seller’s registration and e-invoice applicability before issuing documents.</p>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1 text-sm">Invoice prefix<input className={field} name="prefix" defaultValue={value.prefix} pattern="[A-Za-z0-9]{1,3}" maxLength={3} required/></label>
      <label className="grid gap-1 text-sm">First sequence each financial year<input className={field} type="number" name="start" defaultValue={value.start} min={1} max={999999} required/></label>
      <label className="grid gap-1 text-sm">Issue invoices<select className={field} name="mode" defaultValue={value.mode}>
        <option value="MANUAL">Manually after packing</option><option value="DISPATCH">When dispatch is recorded</option>
      </select></label>
      <label className="grid gap-1 text-sm">GST registration<select className={field} name="registration" defaultValue={value.registration}>
        <option value="UNREGISTERED">Unregistered</option><option value="REGULAR">Regular GST registration</option><option value="COMPOSITION">Composition scheme</option>
      </select></label>
      <label className="grid gap-1 text-sm">Verified seller GSTIN<input className={field} name="verifiedGstin" defaultValue={value.verifiedGstin??""} maxLength={15}/></label>
      <label className="grid gap-1 text-sm">E-invoice applicability<select className={field} name="eInvoice" defaultValue={value.eInvoice}>
        <option value="UNREVIEWED">Review required</option><option value="NOT_REQUIRED">Reviewed and not required</option><option value="REQUIRED">Required</option>
      </select></label>
      <label className="grid gap-1 text-sm">Authorized signatory<input className={field} name="signatory" defaultValue={value.signatory} maxLength={120}/></label>
      <label className="grid gap-1 text-sm">Signatory designation<input className={field} name="designation" defaultValue={value.designation} maxLength={100}/></label>
      <label className="grid gap-1 text-sm">Terms<input className={field} name="terms" defaultValue={value.terms} maxLength={500}/></label>
      <label className="grid gap-1 text-sm">Footer<input className={field} name="footer" defaultValue={value.footer} maxLength={500}/></label>
    </div>
    <label className="flex gap-2 text-sm"><input type="checkbox" name="allowExempt" defaultChecked={value.allowExempt}/>Allow bills of supply for reviewed, wholly exempt supplies</label>
    <label className="flex gap-2 text-sm"><input type="checkbox" name="showPo" defaultChecked={value.showPo}/>Include purchase order and project references</label>
    <label className="flex gap-2 text-sm"><input type="checkbox" name="showHsn" defaultChecked={value.showHsn}/>Show the HSN summary</label>
    <label className="flex gap-2 text-sm"><input type="checkbox" name="showWords" defaultChecked={value.showWords}/>Show the amount in words</label>
    <Button type="submit" disabled={save.isPending}>Save invoice settings</Button>
    {save.error&&<p role="alert" className="text-destructive">{save.error.message}</p>}
    {save.isSuccess&&<p role="status">Invoice settings saved.</p>}
  </form>;
}
