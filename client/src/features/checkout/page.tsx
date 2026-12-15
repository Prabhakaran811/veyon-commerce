"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { useSession, ensureAccess } from "@/features/auth/use-session";
import { AddressForm, AddressSelector, BillingProfileForm, BillingProfileSelector, IndividualBillingForm, PurchaseTypeSelector, addressTypeNames } from "@/features/customer-account/forms";
import { useCustomerRecords } from "@/features/customer-account/hooks";
import type { Address, Business } from "@/features/customer-account/model";
import { billingAddressInput, states } from "@/features/customer-account/model";
import { useShopping } from "@/features/shopping/provider";
import { Availability, ProductImage } from "@/features/products/card";
import { cardSchema, rupees } from "@/features/products/model";
import { ApiRequestError, getApiData, mutateApiData } from "@/services/api";
import { billingSelection, detailsInput, extraInput, paymentType } from "../../../../server/src/modules/checkout/validation";
import { currentKey, getIntent, intentKey } from "./entry";

const tax = z.object({ kind: z.string(), rate: z.string(), value: z.string() });
const summarySchema = z.object({
  codFee: z.string().optional(), codFeeTax: z.string().optional(),
  quantity: z.number(), distinct: z.number(), taxable: z.string(), mrp: z.string(), regular: z.string(),
  productDiscount: z.string(), offerSavings: z.string(), savings: z.string(), taxes: z.array(tax),
  shippingTaxBreakdown: z.array(tax), productTax: z.string(), shipping: z.string(), shippingTax: z.string(),
  totalTax: z.string(), payable: z.string(),
});
const method = z.object({ id: z.uuid(), name: z.string(), description: z.string(), dispatch: z.string(), delivery: z.string(), pickup: z.boolean(), charge: z.string() });
const checkoutSchema = z.object({
  id: z.uuid(), version: z.number(), source: z.enum(["CART", "BUY_NOW"]),
  status: z.enum(["ACTIVE", "READY_FOR_ORDER", "EXPIRED", "CANCELLED", "CONSUMED"]), expiresAt: z.string(),
  details: detailsInput, products: z.array(z.object({ product: cardSchema, quantity: z.number(), problem: z.string().nullable(),
    increment: z.number(), maximum: z.number(),
    dispatch: z.string().nullable(), regularUnit: z.string().nullable(), subtotal: z.string().nullable() })),
  shipping: method.nullable(), available: z.array(method), payments: z.array(z.object({ type: paymentType, name: z.string(), operational: z.boolean() })),
  summary: summarySchema, problems: z.array(z.string()), revision: z.string(), priceChanged: z.boolean(),
  billing: z.union([
    z.object({ type: z.literal("INDIVIDUAL"), stateCode: z.string(),
      contact: z.object({ fullName: z.string(), billingEmail: z.string(), mobile: z.string() }), address: billingAddressInput.strip() }),
    z.object({ type: z.literal("BUSINESS"), stateCode: z.string() }),
  ]).nullable(),
});
type Checkout = z.output<typeof checkoutSchema>;
type Extra = z.output<typeof extraInput>;
const path = "/checkout/sessions";
const panel = "space-y-4 rounded-xl border border-border bg-background p-4 sm:p-6";
const field = "block w-full rounded-md border border-border bg-background px-3 py-2 text-sm";
const errorMessage = (error: unknown) => error instanceof Error ? error.message : "Checkout could not be updated.";
const payNames = { UPI: "UPI", CARD: "Debit or credit card", NET_BANKING: "Net banking", BANK_TRANSFER: "Bank transfer", COD: "Cash on delivery" };

async function sessionRequest<T>(request: () => Promise<T>) {
  try { return await request(); }
  catch (error) {
    if (!(error instanceof ApiRequestError) || error.status !== 401) throw error;
    await ensureAccess();
    return request();
  }
}
function addressText(address: { line1: string; line2?: string | null; locality?: string | null; city: string; stateCode: string; pinCode: string }) {
  return [address.line1, address.line2, address.locality, address.city, states.find(state => state.code === address.stateCode)?.name, address.pinCode, "India"].filter(Boolean).join(", ");
}
function PriceSummary({ quote, ready, busy, continueReview, place, canPlace }: {
  quote: Checkout; ready: boolean; busy: boolean; continueReview: () => void; place: () => void; canPlace: boolean;
}) {
  const totals = quote.summary;
  const rows = [
    ["MRP subtotal before GST", totals.mrp], ["Regular selling subtotal", totals.regular], ["Product discount", totals.productDiscount],
    ["Additional offer savings", totals.offerSavings], ["Taxable product subtotal", totals.taxable],
    ...totals.taxes.map(tax => [tax.kind + " " + tax.rate + "%", tax.value]),
    ["Delivery charge", totals.shipping], ...totals.shippingTaxBreakdown.map(tax => ["Delivery " + tax.kind + " " + tax.rate + "%", tax.value]),
    ...(totals.codFee && Number(totals.codFee) > 0 ? [["COD service charge", totals.codFee], ["COD service charge GST", totals.codFeeTax ?? "0.00"]] : []),
    ["Total GST", totals.totalTax], ["Total product savings", totals.savings],
  ];
  return <aside className={panel + " sticky bottom-2 z-10 lg:top-5 lg:bottom-auto"}>
    <details className="lg:hidden"><summary className="cursor-pointer font-semibold">Price details · {rupees(totals.payable)}</summary>
      <dl className="mt-3 space-y-2 text-sm">{rows.map(([label, value]) => <div key={label} className="flex justify-between gap-3"><dt>{label}</dt><dd>{rupees(value)}</dd></div>)}</dl>
    </details>
    <div className="hidden space-y-3 lg:block">
      <h2 className="text-xl font-bold">Price details</h2><p className="text-sm text-muted-foreground">{totals.distinct} products · {totals.quantity} units</p>
      <dl className="space-y-2 text-sm">{rows.map(([label, value]) => <div key={label} className="flex justify-between gap-3"><dt>{label}</dt><dd>{rupees(value)}</dd></div>)}</dl>
    </div>
    <p className="flex justify-between border-t pt-3 text-lg font-bold"><span>{quote.problems.length ? "Estimated total" : "Total payable"}</span><span>{rupees(totals.payable)}</span></p>
    {quote.status === "READY_FOR_ORDER" ? <Button className="w-full" disabled={busy || !canPlace} onClick={place}>
      {busy ? "Processing…" : "Place Order"}
    </Button> : <Button className="w-full" disabled={!ready || busy} onClick={continueReview}>Review current quote</Button>}
  </aside>;
}
function ExtraForm({ initial, save, busy }: { initial?: Extra; save: (data: Extra) => void; busy: boolean }) {
  const form = useForm<Extra>({ defaultValues: initial ?? { purchaseOrder: "", project: "", department: "", remarks: "", deliveryInstructions: "" } });
  const labels = { purchaseOrder: "Purchase order number", project: "Project reference", department: "Department", remarks: "Order remarks", deliveryInstructions: "Special delivery instructions" };
  return <form className="grid gap-3 sm:grid-cols-2" onSubmit={form.handleSubmit(raw => {
    form.clearErrors();
    const result = extraInput.safeParse(raw);
    if (result.success) save(result.data);
    else for (const issue of result.error.issues) form.setError(issue.path[0] as keyof Extra, { message: issue.message });
  })}>
    {(Object.keys(labels) as (keyof Extra)[]).map(key => <label key={key} className="space-y-1 text-sm font-medium">
      <span>{labels[key]}</span><input className={field} {...form.register(key)} />
      {form.formState.errors[key] && <span className="text-destructive">{form.formState.errors[key]?.message}</span>}
    </label>)}
    <Button variant="secondary" className="justify-self-start" type="submit" disabled={busy}>Save order information</Button>
  </form>;
}
function IndividualContact({ delivery, initial, user, save, busy }: {
  delivery: Address; initial?: { fullName: string; billingEmail: string; mobile: string };
  user?: { fullName: string; email: string }; busy: boolean;
  save: (body: z.output<typeof billingSelection>) => void;
}) {
  const form = useForm({ defaultValues: initial ?? { fullName: user?.fullName ?? delivery.fullName, billingEmail: user?.email ?? "", mobile: delivery.mobile } });
  return <form className="grid gap-3 sm:grid-cols-2" onSubmit={form.handleSubmit(contact => {
    const result = billingSelection.safeParse({ type: "INDIVIDUAL", sameAsDelivery: true, contact });
    if (result.success) save(result.data);
    else for (const issue of result.error.issues) form.setError(issue.path[1] as "fullName" | "billingEmail" | "mobile", { message: issue.message });
  })}>
    {(["fullName", "billingEmail", "mobile"] as const).map((name, index) => <label className="space-y-1 text-sm" key={name}>
      <span>{["Full name", "Billing email", "Mobile number"][index]}</span><input className={field} {...form.register(name)} />
      {form.formState.errors[name] && <span className="text-destructive">{form.formState.errors[name]?.message}</span>}
    </label>)}
    <Button variant="secondary" type="submit" disabled={busy} className="self-end">Use delivery address for billing</Button>
  </form>;
}
type Pointer = { owner: string; id: string };
function loadPointer(owner: string) {
  try {
    const pointer = JSON.parse(sessionStorage.getItem(currentKey) ?? "null") as Pointer | null;
    return pointer?.owner === owner && z.uuid().safeParse(pointer.id).success ? pointer.id : null;
  } catch { return null; }
}
export function CheckoutPage({ owner }: { owner: string }) {
  const { state: cart, error: cartError } = useShopping();
  const session = useSession();
  const router = useRouter();
  const records = useCustomerRecords(owner);
  const queryClient = useQueryClient();
  const [activeId, setActiveId] = useState<string>();
  const [notice, setNotice] = useState("");
  const [accepted, setAccepted] = useState<string>();
  const [addressEditor, setAddressEditor] = useState<Address | "new" | null>(null);
  const [billingEditor, setBillingEditor] = useState<Business | "new" | null>(null);
  const [purchase, setPurchase] = useState<"INDIVIDUAL" | "BUSINESS">();
  const [separate, setSeparate] = useState<boolean>();
  const allowed = session.data?.id === owner;
  const headers = { "X-VEYON-Account": owner };
  const savedEntry = useQuery({
    queryKey: ["checkout-entry", owner], enabled: allowed, staleTime: Infinity, gcTime: 0,
    queryFn: async () => ({ id: loadPointer(owner), intent: getIntent() }),
  });
  const entry = activeId ? { id: activeId, intent: null } : savedEntry.data;
  const key = ["checkout", owner, entry?.id ?? entry?.intent?.token];
  const query = useQuery({
    queryKey: key, enabled: Boolean(allowed && entry && (entry.id || (entry.intent && (entry.intent.source === "BUY_NOW" || cart)))),
    retry: false, refetchInterval: 15000, gcTime: 0,
    queryFn: async ({ signal }) => {
      const id = entry?.id ?? loadPointer(owner);
      if (id) return (await sessionRequest(() => getApiData(path + "/" + id, checkoutSchema, signal, headers))).data;
      if (!entry?.intent) throw new Error("Select cart products or use Buy Now.");
      const { data } = await sessionRequest(() => mutateApiData(path, "POST", entry.intent, checkoutSchema, headers));
      sessionStorage.setItem(currentKey, JSON.stringify({ owner, id: data.id }));
      sessionStorage.removeItem(intentKey);
      return data;
    },
  });
  const quote = allowed ? query.data : undefined;
  const mutation = useMutation({
    gcTime: 0,
    mutationFn: async ({ section, value, method = "PATCH" }: { section: string; value: unknown; method?: "PATCH" | "POST" }) => {
      if (!quote || !allowed) throw new Error("Your checkout is unavailable.");
      await queryClient.cancelQueries({ queryKey: key });
      return (await sessionRequest(() => mutateApiData(path + "/" + quote.id + "/" + section, method, { version: quote.version, value }, checkoutSchema, headers))).data;
    },
    onSuccess: result => queryClient.setQueryData(key, result),
    onError: () => { void query.refetch(); },
  });
  const order = useMutation({
    retry: false,
    mutationFn: async (attempt: { checkoutId: string; revision: string; key: string }) =>
      (await sessionRequest(() => mutateApiData("/orders", "POST", attempt, z.object({ number: z.string() }), headers))).data,
    onSuccess: result => {
      sessionStorage.removeItem(currentKey);
      void queryClient.invalidateQueries();
      router.replace("/orders/" + result.number + "/confirmation");
    },
    onError: error => { setNotice(errorMessage(error)); void query.refetch(); },
  });
  const busy = mutation.isPending || records.mutation.isPending || order.isPending;
  function place(recover = false) {
    if (!quote || order.isPending) return;
    const storageKey = "veyon-place-order-" + quote.id;
    const stored = z.object({ checkoutId: z.uuid(), key: z.uuid(), revision: z.string() })
      .safeParse(JSON.parse(sessionStorage.getItem(storageKey) ?? "null"));
    if (recover && !stored.success) { setNotice("This checkout already has an order. Open My Orders to view it."); return; }
    const attempt = stored.success && (recover || stored.data.revision === quote.revision) ? stored.data :
      { checkoutId: quote.id, key: crypto.randomUUID(), revision: quote.revision };
    sessionStorage.setItem(storageKey, JSON.stringify(attempt));
    order.mutate(attempt);
  }
  const change = (section: string, value: unknown, method?: "PATCH" | "POST") => {
    setNotice("");
    return mutation.mutateAsync({ section, value, method }).catch(error => {
      setNotice(errorMessage(error)); throw error;
    });
  };
  const run = (section: string, value: unknown, method?: "PATCH" | "POST") => { void change(section, value, method).catch(() => undefined); };
  function refresh() {
    if (quote && quote.id !== activeId && quote.id !== entry?.id) setActiveId(quote.id);
    else void query.refetch();
  }
  if (!entry || session.isPending) return <p role="status" className={panel}>Loading checkout…</p>;
  if (!allowed) return <p role="alert" className={panel}>Sign in with your customer account to continue. <Link href="/login?next=/checkout">Sign in</Link></p>;
  if (!entry.id && !entry.intent) return <p className={panel}>Select products to begin checkout. <Link className="font-semibold text-primary" href="/cart">Go to cart</Link></p>;
  if (!quote && (query.isError || cartError)) return <div role="alert" className={panel}>
    <p>{query.error ? errorMessage(query.error) : cartError}</p><Button onClick={refresh}>Try again</Button> <Link className="text-primary" href="/cart">Return to cart</Link>
  </div>;
  if (!quote) return <p role="status" className={panel}>Preparing your checkout…</p>;
  if (quote.status === "CONSUMED") return <div className={panel}>
    <p>An order was already created from this checkout.</p>
    <Button disabled={busy} onClick={() => place(true)}>Recover order confirmation</Button>
    <Link className="ml-3 text-primary" href="/account/orders">My Orders</Link>
    {notice && <p role="alert">{notice}</p>}
  </div>;
  if (quote.status === "EXPIRED" || quote.status === "CANCELLED") return <div className={panel}>
    <p>This checkout {quote.status === "EXPIRED" ? "expired" : "was cancelled"}.</p>
    <Button asChild><Link href={quote.source === "CART" ? "/cart" : "/products/" + quote.products[0]?.product.slug}>Start a new checkout</Link></Button>
  </div>;
  const addresses = records.saved.data ?? [];
  const profiles = records.profiles.data ?? [];
  const delivery = addresses.find(row => row.id === quote.details.deliveryId);
  const billing = quote.details.billing;
  const profile = billing?.type === "BUSINESS" ? profiles.find(row => row.id === billing.profileId) : undefined;
  const purchaseType = purchase ?? billing?.type ?? "INDIVIDUAL";
  const different = separate ?? (billing?.type === "INDIVIDUAL" && !billing.sameAsDelivery);
  const billingSaved = billing?.type === purchaseType &&
    (billing.type !== "INDIVIDUAL" || billing.sameAsDelivery === !different);
  const canReview = !quote.problems.length && billingSaved && !addressEditor && !billingEditor &&
    (!quote.priceChanged || accepted === quote.revision);
  const stage = !delivery ? 1 : !quote.billing ? 2 : !quote.shipping ? 3 : 4;
  return <div className="space-y-5">
    <ol aria-label="Checkout progress" className="flex flex-wrap gap-2 text-sm font-semibold">
      {["Cart", "Delivery Address", "Billing Information", "Delivery Method", "Order Review", "Payment · Future", "Confirmation · Future"].map((step, i) =>
        <li key={step} aria-current={i === stage ? "step" : undefined} className={"rounded-md px-2.5 py-1 " + (i === stage ? "bg-primary text-primary-foreground" : "bg-muted")}>{step}</li>)}
    </ol>
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_23rem]">
      <div className="min-w-0 space-y-4">
        <section id="delivery-address" className={panel}>
          <h2 className="text-xl font-bold">Delivery address</h2>
          {records.saved.isError && <Button variant="secondary" onClick={() => void records.saved.refetch()}>Retry loading addresses</Button>}
          <AddressSelector addresses={addresses} value={quote.details.deliveryId ?? ""} onChange={id => { if (id) run("address", { deliveryId: id }); }} />
          {delivery && <p className="text-sm"><strong>{delivery.fullName}</strong>{delivery.company && " · " + delivery.company} · {addressTypeNames[delivery.type]} · {delivery.mobile}<br />
            {addressText(delivery)}{delivery.instructions && <><br />{delivery.instructions}</>}</p>}
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" disabled={busy || Boolean(addressEditor)} onClick={() => setAddressEditor("new")}>Add address</Button>
            {delivery && <Button variant="ghost" disabled={busy || Boolean(addressEditor)} onClick={() => setAddressEditor(delivery)}>Edit selected address</Button>}
          </div>
          {addressEditor && <AddressForm address={addressEditor === "new" ? undefined : addressEditor} close={() => setAddressEditor(null)} busy={busy}
            save={async body => {
              await records.mutation.mutateAsync({ type: "addresses", method: addressEditor === "new" ? "POST" : "PATCH",
                suffix: addressEditor === "new" ? "" : "/" + addressEditor.id, body });
              setAddressEditor(null); refresh();
            }} />}
        </section>
        <section id="billing" className={panel}>
          <h2 className="text-xl font-bold">Billing information</h2>
          <PurchaseTypeSelector value={purchaseType} onChange={setPurchase} />
          {purchaseType === "BUSINESS" ? <>
            {records.profiles.isError && <Button variant="secondary" onClick={() => void records.profiles.refetch()}>Retry loading billing profiles</Button>}
            <BillingProfileSelector profiles={profiles} value={profile?.id ?? ""} onChange={profileId => { if (profileId) run("billing", { type: "BUSINESS", profileId }); }} />
            {profile && <div className="text-sm"><strong>{profile.companyName}</strong><p>{profile.contactName} · {profile.mobile} · {profile.billingEmail}</p>
              <p>{addressText(profile.registeredAddress)}</p>
              <p>{profile.gstin ? "GSTIN " + profile.gstin + " · Format validated" : "Unregistered business"}</p></div>}
            <div className="flex gap-2">
              <Button variant="secondary" disabled={busy || Boolean(billingEditor)} onClick={() => setBillingEditor("new")}>Add billing profile</Button>
              {profile && <Button variant="ghost" disabled={busy || Boolean(billingEditor)} onClick={() => setBillingEditor(profile)}>Edit billing profile</Button>}
            </div>
            {billingEditor && <BillingProfileForm addresses={addresses} profile={billingEditor === "new" ? undefined : billingEditor} close={() => setBillingEditor(null)}
              busy={busy} save={async body => {
                await records.mutation.mutateAsync({ type: "business", method: billingEditor === "new" ? "POST" : "PATCH",
                  suffix: billingEditor === "new" ? "" : "/" + billingEditor.id, body });
                setBillingEditor(null); refresh();
              }} />}
          </> : <>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={different} onChange={event => setSeparate(event.target.checked)} />Use a separate billing address</label>
            {different ? <IndividualBillingForm addresses={addresses} initial={session.data ? { fullName: session.data.fullName, billingEmail: session.data.email, mobile: session.data.phone ?? "" } : undefined}
              busy={busy} close={() => setSeparate(false)} save={async individual => { await change("billing", { type: "INDIVIDUAL", sameAsDelivery: false, individual }); }} />
              : delivery ? <IndividualContact key={delivery.id} delivery={delivery} user={session.data ?? undefined} busy={busy}
                initial={billing?.type === "INDIVIDUAL" && billing.sameAsDelivery ? billing.contact : undefined} save={value => run("billing", value)} />
                : <p className="text-sm text-muted-foreground">Choose a delivery address to use it for billing.</p>}
          </>}
          {quote.billing?.type === "INDIVIDUAL" && <div className="rounded-lg border p-3 text-sm">
            <strong>Saved individual billing</strong>
            <p>{quote.billing.contact.fullName} · {quote.billing.contact.billingEmail} · {quote.billing.contact.mobile}</p>
            <p>{addressText(quote.billing.address)}</p>
          </div>}
        </section>
        <section id="delivery-method" className={panel}>
          <h2 className="text-xl font-bold">Delivery method</h2>
          {delivery && !quote.available.length && <p className="text-sm">Delivery is currently unavailable for this location. Please contact our sales team.</p>}
          {!delivery && <p className="text-sm text-muted-foreground">Choose a delivery address to see available methods.</p>}
          {quote.available.map(item => <label key={item.id} className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm">
            <input type="radio" name="shipping" checked={quote.shipping?.id === item.id} disabled={busy} onChange={() => run("shipping", { shippingId: item.id })} />
            <span><strong>{item.name} · {rupees(item.charge)} before GST</strong><br />{item.description}<br />Estimated dispatch {item.dispatch} · Estimated delivery {item.delivery}</span>
          </label>)}
        </section>
        <section id="review" className={panel}>
          <div className="flex flex-wrap justify-between gap-2"><h2 className="text-xl font-bold">Order review</h2>
            {quote.source === "CART" && <Link className="text-sm font-semibold text-primary" href="/cart">Change cart items</Link>}</div>
          {quote.products.map(({ product, quantity, problem, subtotal, dispatch, regularUnit, increment, maximum }) => <article key={product.id} className="flex gap-3 border-b pb-3">
            <ProductImage url={product.images[0]?.url} className="size-20 shrink-0" />
            <div className="min-w-0 space-y-1 text-sm">
              <h3 className="font-semibold"><Link href={"/products/" + product.slug}>{product.name}</Link></h3>
              <p>{product.brand?.name} · SKU {product.sku}{product.mpn && " · MPN " + product.mpn}</p>
              <Availability status={product.availability} />
              <p>{quantity} {product.unit} · {product.price ? rupees(product.price.final) + " each incl. GST" : "Price unavailable"}</p>
              {product.price?.mrp && <p>MRP {rupees(product.price.mrp)} · Regular {regularUnit && rupees(regularUnit)} · GST {product.price.gstRate}% {product.price.discount > 0 && "· " + product.price.discount + "% off"}</p>}
              {subtotal && <p className="font-semibold">Line total {rupees(subtotal)}</p>}
              {dispatch && <p>Estimated dispatch {dispatch}</p>}
              {problem && <p className="text-destructive">{problem}</p>}
              {quote.source === "BUY_NOW" && <form className="flex flex-wrap gap-2" onSubmit={event => {
                event.preventDefault(); run("items", { quantity: Number(new FormData(event.currentTarget).get("quantity")) });
              }}>
                <input key={quantity} className="w-20 rounded border bg-background px-2" name="quantity" aria-label="Checkout quantity" type="number"
                  min={product.minOrder} max={maximum} step={increment} disabled={!maximum} defaultValue={quantity} required />
                <Button size="sm" variant="secondary" disabled={busy || !maximum} type="submit">Update quantity</Button>
              </form>}
            </div>
          </article>)}
          {quote.priceChanged && <label className="flex items-start gap-2 rounded border p-3 text-sm" role="status">
            <input type="checkbox" checked={accepted === quote.revision} onChange={event => setAccepted(event.target.checked ? quote.revision : undefined)} />
            Prices or totals changed. I have reviewed and accept the current quote.
          </label>}
          {quote.problems.length > 0 && <ul className="list-disc space-y-1 pl-5 text-sm text-destructive">{quote.problems.map(problem => <li key={problem}>{problem}</li>)}</ul>}
          {quote.status === "READY_FOR_ORDER" && <p role="status" className="rounded bg-accent p-3 font-semibold text-accent-foreground">Review complete. Choose an available payment method to place the order.</p>}
        </section>
        <section className={panel}>
          <h2 className="text-xl font-bold">Payment method</h2>
          {!quote.payments.some(item => item.operational) && <p className="text-sm text-muted-foreground">No order payment method is configured for this checkout. Contact sales.</p>}
          <select aria-label="Payment method" className={field} value={quote.details.payment ?? ""} disabled={busy}
            onChange={event => run("payment-preference", { payment: event.target.value || null })}>
            <option value="">No preference</option>
            {paymentType.options.filter(type => quote.payments.some(item=>item.type===type && item.operational)).map(type => {
              const item = quote.payments.find(row => row.type === type);
              return <option key={type} value={type} disabled={!item?.operational}>{item?.operational ? item.name : payNames[type] + " · unavailable"}</option>;
            })}
          </select>
        </section>
        <section className={panel}><h2 className="text-xl font-bold">Additional order information</h2>
          <ExtraForm initial={quote.details.extra} busy={busy} save={value => run("additional-information", value)} />
        </section>
        {notice && <p role="alert" className="rounded-md border p-3 text-sm text-destructive">{notice}</p>}
        <Button variant="ghost" disabled={busy} onClick={() => { if (window.confirm("Cancel this checkout session?")) run("cancel", null, "POST"); }}>Cancel checkout</Button>
      </div>
      <PriceSummary quote={quote} busy={busy} ready={canReview}
        canPlace={canReview && quote.payments.some(item => item.type === quote.details.payment && item.operational)}
        place={() => place()}
        continueReview={() => run("review", { revision: quote.revision, acceptChanges: accepted === quote.revision }, "POST")} />
    </div>
  </div>;
}
