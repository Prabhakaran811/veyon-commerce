"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { ensureAccess } from "@/features/auth/use-session";
import { states, type Address } from "@/features/customer-account/model";
import { ApiRequestError, getApiData, mutateApiData } from "@/services/api";
import { defaults, paymentType, settingsInput, type Settings } from "../../../../server/src/modules/checkout/validation";

const schema = z.object({ value: settingsInput, version: z.number(), updatedAt: z.string().nullable(), actorId: z.uuid().nullable() });
type Loaded = z.output<typeof schema>;
type Seller = NonNullable<Settings["seller"]>;
type Zone = Settings["zones"][number];
type Method = Settings["methods"][number];
type Payment = Settings["payments"][number];
const path = "/admin/commerce-settings";
const key = ["admin", "commerce-settings"];
const box = "space-y-4 rounded-xl border border-border bg-background p-4 sm:p-6";
const grid = "grid gap-3 sm:grid-cols-2 xl:grid-cols-3";
const field = "mt-1 block w-full rounded-md border border-border bg-background px-3 py-2 text-sm";
const blankAddress = { line1: "", line2: "", locality: "", landmark: "", city: "", district: "", stateCode: "", pinCode: "", countryCode: "IN" as const };
const blankSeller: Seller = { legalName: "", tradeName: "", gstRegistered: false, gstin: null, email: "", mobile: "", registeredAddress: blankAddress, dispatchAddress: blankAddress };
const names = { UPI: "UPI", CARD: "Debit or credit card", NET_BANKING: "Net banking", BANK_TRANSFER: "Bank transfer", COD: "Cash on delivery" };

async function authed<T>(work: () => Promise<T>) {
  try { return await work(); } catch (error) {
    if (!(error instanceof ApiRequestError) || error.status !== 401) throw error;
    await ensureAccess();
    return work();
  }
}
function Text({ label, value, change, type }: { label: string; value?: string | null; change: (value: string) => void; type?: string }) {
  return <label className="text-sm font-medium">{label}<input className={field} type={type ?? "text"} value={value ?? ""}
    onChange={event => change(event.target.value)} /></label>;
}
function Check({ label, value, change }: { label: string; value: boolean; change: (value: boolean) => void }) {
  return <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={value} onChange={event => change(event.target.checked)} />{label}</label>;
}
function StateList({ value, change }: { value: string[]; change: (value: string[]) => void }) {
  return <label className="text-sm font-medium">States and union territories
    <select className={field} multiple value={value} onChange={event => change(Array.from(event.target.selectedOptions, option => option.value))}>
      {states.map(state => <option key={state.code} value={state.code}>{state.name}</option>)}
    </select>
  </label>;
}

type Location = Seller["registeredAddress"];
function LocationFields({ title, value, change }: { title: string; value: Location; change: (location: Location) => void }) {
  const fields = { line1: "Address line 1", line2: "Address line 2", locality: "Locality", city: "City", district: "District", pinCode: "PIN code" };
  return <fieldset className={grid + " rounded-lg border p-3"}><legend className="px-1 font-semibold">{title}</legend>
    {(Object.keys(fields) as (keyof typeof fields)[]).map(key => <Text key={key} label={fields[key]} value={value[key]} change={part => change({ ...value, [key]: part })} />)}
    <label className="text-sm font-medium">State or union territory<select className={field} value={value.stateCode}
      onChange={event => change({ ...value, stateCode: event.target.value as Address["stateCode"] })}>
      <option value="">Select state</option>{states.map(state => <option key={state.code} value={state.code}>{state.name}</option>)}
    </select></label>
  </fieldset>;
}
function replace<T>(values: T[], index: number, next: T) { return values.map((value, i) => i === index ? next : value); }

function CommerceEditor({ loaded }: { loaded: Loaded }) {
  const [value, setValue] = useState(loaded.value);
  const [section, setSection] = useState("Seller and checkout");
  const [filter, setFilter] = useState("");
  const [notice, setNotice] = useState("");
  const [problem, setProblem] = useState("");
  const client = useQueryClient();
  const [version, setVersion] = useState(loaded.version);
  const [updatedAt, setUpdatedAt] = useState(loaded.updatedAt);
  const mutation = useMutation({
    mutationFn: async (settings: Settings) => (await authed(() => mutateApiData(path, "PATCH", { version, value: settings }, schema))).data,
    onSuccess: result => {
      client.setQueryData(key, result); setValue(result.value); setVersion(result.version); setUpdatedAt(result.updatedAt); setNotice("Commerce settings saved.");
    },
  });
  const busy = mutation.isPending;
  const general = value.general;
  const seller = value.seller ?? blankSeller;
  const updateGeneral = (change: Partial<Settings["general"]>) => setValue({ ...value, general: { ...general, ...change } });
  const updateSeller = (change: Partial<Seller>) => setValue({ ...value, seller: { ...seller, ...change } });
  const matches = (name: string) => name.toLowerCase().includes(filter.toLowerCase().trim());
  const remove = (message: string, change: () => void) => { if (window.confirm(message)) change(); };
  function save() {
    setProblem(""); setNotice("");
    const result = settingsInput.safeParse({ ...value,
      payments:value.payments.map(payment=>({...payment,excludedProductIds:payment.excludedProductIds?.filter(Boolean)})),
      zones: value.zones.map(zone => ({
      ...zone, pins: zone.pins.filter(Boolean), ranges: zone.ranges.filter(range => range.from || range.to),
    })) });
    if (!result.success) {
      const first = result.error.issues[0];
      setProblem((first?.path.map(String).join(" · ") || "Settings") + " — " + (first?.message ?? "Review the form."));
      return;
    }
    void mutation.mutateAsync(result.data).catch(error => setProblem(error instanceof Error ? error.message : "Settings could not be saved."));
  }

  return <div className="space-y-4">
    <div className="flex flex-wrap gap-2" aria-label="Commerce configuration sections">
      {["Seller and checkout", "Shipping zones", "Shipping methods", "Payment preferences"].map(name =>
        <Button key={name} size="sm" variant={section === name ? "default" : "secondary"} onClick={() => { setSection(name); setFilter(""); }}
          aria-pressed={section === name}>{name}</Button>)}
    </div>
    {section === "Seller and checkout" && <>
      <section className={box}>
        <h2 className="text-xl font-bold">Seller information</h2>
        <div className={grid}>
          <Text label="Registered legal name" value={seller.legalName} change={legalName => updateSeller({ legalName })} />
          <Text label="Trade name" value={seller.tradeName} change={tradeName => updateSeller({ tradeName })} />
          <Text label="Business email" type="email" value={seller.email} change={email => updateSeller({ email })} />
          <Text label="Business mobile (+91)" type="tel" value={seller.mobile} change={mobile => updateSeller({ mobile })} />
          <Check label="Seller is GST registered" value={seller.gstRegistered} change={gstRegistered => updateSeller({ gstRegistered, gstin: gstRegistered ? seller.gstin : null })} />
          {seller.gstRegistered && <Text label="Seller GSTIN" value={seller.gstin} change={gstin => updateSeller({ gstin })} />}
        </div>
        <LocationFields title="Registered business address" value={seller.registeredAddress} change={registeredAddress => updateSeller({ registeredAddress })} />
        <LocationFields title="Dispatch address" value={seller.dispatchAddress} change={dispatchAddress => updateSeller({ dispatchAddress })} />
      </section>
      <section className={box}>
        <h2 className="text-xl font-bold">Checkout and tax</h2>
        <div className={grid}>
          <Text label="Minimum taxable order subtotal (₹)" value={general.minimum} change={minimum => updateGeneral({ minimum })} />
          <Text label="Maximum taxable order subtotal (₹)" value={general.maximum} change={maximum => updateGeneral({ maximum: maximum || null })} />
          <Text label="Session duration (minutes)" type="number" value={String(general.expiresMinutes)} change={duration => updateGeneral({ expiresMinutes: Number(duration) })} />
          <Text label="Bank transfer reservation (minutes)" type="number" value={String(general.bankReservationMinutes ?? 1440)} change={duration => updateGeneral({ bankReservationMinutes: Number(duration) })} />
          <Text label="Future online reservation (minutes)" type="number" value={String(general.onlineReservationMinutes ?? 30)} change={duration => updateGeneral({ onlineReservationMinutes: Number(duration) })} />
          <Text label="Default dispatch estimate" value={general.dispatch} change={dispatch => updateGeneral({ dispatch })} />
          <Text label="Shipping GST rate (%)" value={general.shippingTaxRate} change={shippingTaxRate => updateGeneral({ shippingTaxRate })} />
          <p className="text-sm">INR · Tax rounds per line to the nearest paisa. Product GST rates come from the catalog.</p>
          <Check label="Allow backorders when the product permits them" value={general.backorders} change={backorders => updateGeneral({ backorders })} />
          <Check label="Enable individual purchases" value={general.individual} change={individual => updateGeneral({ individual })} />
          <Check label="Enable business purchases" value={general.business} change={business => updateGeneral({ business })} />
        </div>
      </section>
    </>}
    {(section === "Shipping zones" || section === "Shipping methods") && <div className={box}>
      <Text label={"Search " + section.toLowerCase()} value={filter} change={setFilter} />
      {section === "Shipping zones" ? <Button size="sm" onClick={() => { setFilter(""); setValue({ ...value, zones: [...value.zones, {
        id: crypto.randomUUID(), name: "", description: "", states: [], pins: [], ranges: [], priority: 0, active: false,
      }] }); }}>Add shipping zone</Button> : <Button size="sm" disabled={!value.zones.length} onClick={() => { setFilter(""); setValue({ ...value, methods: [...value.methods, {
        id: crypto.randomUUID(), zoneId: value.zones[0].id, name: "", description: "", pickup: false,
        charge: "0", freeAt: null, minimum: "0", maximum: null, dispatch: "", delivery: "", priority: 0, active: false,
      }] }); }}>Add shipping method</Button>}
    </div>}
    {section === "Shipping zones" && value.zones.map((row, index) => {
      if (!matches(row.name)) return null;
      const change = (patch: Partial<Zone>) => setValue({ ...value, zones: replace(value.zones, index, { ...row, ...patch }) });
      return <section key={row.id} className={box}>
        <h2 className="text-lg font-bold">{row.name || "New shipping zone"}</h2>
        <div className={grid}>
          <Text label="Zone name" value={row.name} change={name => change({ name })} />
          <Text label="Description" value={row.description} change={description => change({ description })} />
          <Text label="Priority (lower first)" type="number" value={String(row.priority)} change={priority => change({ priority: Number(priority) })} />
          <StateList value={row.states} change={states => change({ states })} />
          <Text label="Exact PIN codes (comma separated)" value={row.pins.join(", ")} change={pins => change({ pins: pins.split(",").map(pin => pin.trim()) })} />
          <Text label="PIN ranges (start-end, comma separated)" value={row.ranges.map(range => range.from + "-" + range.to).join(", ")}
            change={ranges => change({ ranges: ranges.split(",").map(pair => { const [from, to] = pair.trim().split("-"); return { from, to: to ?? "" }; }) })} />
          <Check label="Zone active" value={row.active} change={active => change({ active })} />
        </div>
        <Button size="sm" variant="ghost" onClick={() => remove("Remove this zone and its delivery methods from the draft?", () =>
          setValue({ ...value, zones: value.zones.filter(zone => zone.id !== row.id), methods: value.methods.filter(method => method.zoneId !== row.id) }))}>Remove zone</Button>
      </section>;
    })}
    {section === "Shipping methods" && value.methods.map((row, index) => {
      if (!matches(row.name)) return null;
      const change = (patch: Partial<Method>) => setValue({ ...value, methods: replace(value.methods, index, { ...row, ...patch }) });
      return <section key={row.id} className={box}>
        <h2 className="text-lg font-bold">{row.name || "New delivery method"}</h2>
        <div className={grid}>
          <Text label="Method name" value={row.name} change={name => change({ name })} />
          <Text label="Description" value={row.description} change={description => change({ description })} />
          <label className="text-sm font-medium">Zone<select className={field} value={row.zoneId} onChange={event => change({ zoneId: event.target.value })}>
            {value.zones.map(zone => <option key={zone.id} value={zone.id}>{zone.name || "Unnamed zone"}</option>)}
          </select></label>
          <Text label="Delivery charge before GST (₹)" value={row.charge} change={charge => change({ charge })} />
          <Text label="Free shipping from taxable subtotal (₹)" value={row.freeAt} change={freeAt => change({ freeAt: freeAt || null })} />
          <Text label="Minimum taxable subtotal (₹)" value={row.minimum} change={minimum => change({ minimum })} />
          <Text label="Maximum taxable subtotal (₹)" value={row.maximum} change={maximum => change({ maximum: maximum || null })} />
          <Text label="Estimated dispatch" value={row.dispatch} change={dispatch => change({ dispatch })} />
          <Text label="Estimated delivery" value={row.delivery} change={delivery => change({ delivery })} />
          <Text label="Display order" type="number" value={String(row.priority)} change={priority => change({ priority: Number(priority) })} />
          <Check label="Customer pickup" value={row.pickup} change={pickup => change({ pickup })} />
          <Check label="Method active" value={row.active} change={active => change({ active })} />
        </div>
        <Button variant="ghost" size="sm" onClick={() => remove("Remove this delivery method from the draft?", () =>
          setValue({ ...value, methods: value.methods.filter(method => method.id !== row.id) }))}>Remove method</Button>
      </section>;
    })}
    {section === "Payment preferences" && <>
      <p className="text-sm text-muted-foreground">Enable cash on delivery or bank transfer to accept orders. Online payment processing is unavailable.</p>
      {paymentType.options.map(type => {
        const row: Payment = value.payments.find(payment => payment.type === type) ?? {
          type, name: names[type], minimum: "0", maximum: null, states: [], priority: 0, active: false,
        };
        function change(patch: Partial<Payment>) {
          setValue({ ...value, payments: [...value.payments.filter(payment => payment.type !== type), { ...row, ...patch }] });
        }
        return <section key={type} className={box}><h2 className="text-lg font-bold">{names[type]}</h2>
          <div className={grid}>
            <Text label="Display name" value={row.name} change={name => change({ name })} />
            <Text label="Minimum taxable subtotal (₹)" value={row.minimum} change={minimum => change({ minimum })} />
            <Text label="Maximum taxable subtotal (₹)" value={row.maximum} change={maximum => change({ maximum: maximum || null })} />
            <Text label="Display order" type="number" value={String(row.priority)} change={priority => change({ priority: Number(priority) })} />
            <StateList value={row.states} change={states => change({ states })} />
            {type === "BANK_TRANSFER" || type === "COD"
              ? <Check label="Accept orders with this method" value={row.active && Boolean(row.acceptOrders)}
                change={active => change({ active, acceptOrders: active })} />
              : <Check label="Enable future preference" value={row.active} change={active => change({ active })} />}
            <label className="text-sm font-medium">Eligible delivery methods
              <select className={field} multiple value={row.shippingIds ?? []} onChange={event =>
                change({ shippingIds: Array.from(event.target.selectedOptions, option => option.value) })}>
                {value.methods.map(method => <option key={method.id} value={method.id}>{method.name}</option>)}
              </select>
            </label>
            {type === "BANK_TRANSFER" && <>
              <label className="text-sm font-medium">Business bank transfer instructions
                <textarea className={field} maxLength={1500} value={row.instructions ?? ""} onChange={event =>
                  change({ instructions: event.target.value, verifiedInstructions: false })} />
              </label>
              <Check label="I verified these business payment instructions" value={row.verifiedInstructions ?? false}
                change={verifiedInstructions => change({ verifiedInstructions })} />
            </>}
            {type === "COD" && <>
              <Text label="High-value review threshold (₹)" value={row.reviewAbove} change={reviewAbove=>change({reviewAbove:reviewAbove||null})}/>
              <Text label="COD service charge before GST (₹)" value={row.fee} change={fee=>change({fee:fee||undefined})}/>
              <Text label="COD service charge GST (%)" value={row.feeTaxRate} change={feeTaxRate=>change({feeTaxRate:feeTaxRate||undefined})}/>
              <Text label="COD-excluded product UUIDs (comma separated)" value={(row.excludedProductIds??[]).join(",")} change={raw=>change({excludedProductIds:raw.split(",").map(x=>x.trim())})}/>
              <label className="text-sm font-medium">Eligible shipping zones
                <select className={field} multiple value={row.zoneIds??[]} onChange={e=>change({zoneIds:Array.from(e.target.selectedOptions,x=>x.value)})}>
                  {value.zones.map(zone=><option key={zone.id} value={zone.id}>{zone.name}</option>)}
                </select>
              </label>
            </>}
          </div>
        </section>;
      })}
    </>}
    <div className="sticky bottom-2 flex flex-wrap items-center gap-3 rounded-xl border bg-background p-4 shadow-sm">
      <Button onClick={save} disabled={busy}>{busy ? "Saving…" : "Save commerce settings"}</Button>
      <Button variant="secondary" disabled={busy} onClick={() => { setValue(loaded.value); setVersion(loaded.version); setUpdatedAt(loaded.updatedAt); setNotice(""); setProblem(""); }}>Reset draft</Button>
      {updatedAt && <p className="text-sm text-muted-foreground">Revision {version} · Updated {new Date(updatedAt).toLocaleString("en-IN")}</p>}
      {notice && <p role="status" className="w-full text-sm text-primary">{notice}</p>}
      {problem && <p role="alert" className="w-full text-sm text-destructive">{problem}</p>}
    </div>
  </div>;
}
export function CommerceSettingsPage() {
  const query = useQuery({ queryKey: key, retry: false, queryFn: async ({ signal }) => (await authed(() => getApiData(path, schema, signal))).data });
  if (query.isPending) return <p role="status" className={box}>Loading commerce settings…</p>;
  if (query.isError) return <div role="alert" className={box}><p>{query.error.message}</p><Button onClick={() => void query.refetch()}>Retry</Button></div>;
  return <CommerceEditor loaded={query.data ?? { value: defaults, version: 0, updatedAt: null, actorId: null }} />;
}
