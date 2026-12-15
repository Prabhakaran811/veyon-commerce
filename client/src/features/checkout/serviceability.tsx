"use client";

import { useMutation } from "@tanstack/react-query";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { states } from "@/features/customer-account/model";
import { getApiData } from "@/services/api";

const result = z.object({
  serviceable: z.boolean(),
  methods: z.array(z.object({name:z.string(),dispatch:z.string(),delivery:z.string()})),
});

export function DeliveryAvailability() {
  const check=useMutation({mutationFn:async (params:URLSearchParams)=>
    (await getApiData("/shipping/check-serviceability?"+params,result)).data});
  return <section className="space-y-2 border-t pt-3">
    <h2 className="font-semibold">Check delivery availability</h2>
    <form className="flex flex-wrap items-end gap-2 text-sm" onChange={()=>check.reset()} onSubmit={event=>{
      event.preventDefault();
      const form=new FormData(event.currentTarget);
      check.mutate(new URLSearchParams({stateCode:String(form.get("stateCode")),pinCode:String(form.get("pinCode")).trim()}));
    }}>
      <label className="grid gap-1">State or union territory
        <select className="max-w-full rounded border bg-background p-2" name="stateCode" required defaultValue="">
          <option value="">Select state</option>
          {states.map(state=><option key={state.code} value={state.code}>{state.name}</option>)}
        </select>
      </label>
      <label className="grid gap-1">PIN code
        <input className="w-28 rounded border bg-background p-2" name="pinCode" inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} required/>
      </label>
      <Button size="sm" type="submit" disabled={check.isPending}>{check.isPending?"Checking…":"Check"}</Button>
    </form>
    {check.error&&<p className="text-sm text-destructive" role="alert">{check.error.message}</p>}
    {check.data&&<div className="space-y-1 text-sm" role="status">
      <p>{check.data.serviceable?"Delivery is configured for this location. Checkout confirms options for your order.":"Door delivery is currently unavailable for this location."}</p>
      {check.data.methods.map((method,index)=><p key={index}>{method.name} · Dispatch {method.dispatch} · Delivery {method.delivery}</p>)}
    </div>}
  </section>;
}
