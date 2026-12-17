"use client";

import Link from "next/link";
import { Building2, Factory, Home, Mail, MapPin, Pencil, Phone, Plus, ReceiptText, Trash2, Truck, Warehouse } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { AddressForm, BillingProfileForm, addressTypeNames } from "./forms";
import { useCustomerRecords } from "./hooks";
import { states, type Address, type Business } from "./model";

const panel = "rounded-xl border border-border bg-background p-5 sm:p-6";
const tag = "rounded-full bg-accent px-2.5 py-1 text-xs font-semibold text-accent-foreground";
const icons = { HOME: Home, OFFICE: Building2, FACTORY: Factory, WAREHOUSE: Warehouse, OTHER: MapPin };
type Location = Pick<Address, "line1" | "city" | "district" | "stateCode" | "pinCode"> & { line2?: string | null; locality?: string | null; landmark?: string | null };

function FormattedAddress({ row }: { row: Location }) {
  const state = states.find(state => state.code === row.stateCode)?.name;
  return <address className="text-sm not-italic leading-relaxed">
    <span className="block">{[row.line1, row.line2].filter(Boolean).join(", ")}</span>
    {(row.locality || row.landmark) && <span className="block">{[row.locality, row.landmark].filter(Boolean).join(", ")}</span>}
    <span className="block">{[row.city, row.district && row.district !== row.city ? row.district : null, state].filter(Boolean).join(", ")} · {row.pinCode}</span>
    <span>India</span>
  </address>;
}
function Loading() {
  return <div role="status" className="grid animate-pulse gap-4 sm:grid-cols-2">
    <span className="sr-only">Loading saved records…</span><div className="h-52 rounded-xl bg-muted" /><div className="h-52 rounded-xl bg-muted" />
  </div>;
}
function Notice({ message, error = false }: { message: string; error?: boolean }) {
  return message ? <p role={error ? "alert" : "status"} className={"fixed right-4 bottom-4 z-50 rounded-lg border bg-background px-4 py-3 text-sm shadow-lg " + (error ? "text-destructive" : "text-primary")}>{message}</p> : null;
}
function useNotice() {
  const [notice, setNotice] = useState({ message: "", error: false });
  useEffect(() => {
    if (!notice.message) return;
    const timer = window.setTimeout(() => setNotice({ message: "", error: false }), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  return { notice, success: (message: string) => setNotice({ message, error: false }), fail: (error: unknown) =>
    setNotice({ message: error instanceof Error ? error.message : "The request failed. Try again.", error: true }) };
}
function LoadError({ retry }: { retry: () => void }) {
  return <div className={panel} role="alert"><p>Saved records could not be loaded.</p><Button className="mt-3" onClick={retry}>Try again</Button></div>;
}

export function AddressCard({ row, edit, remove, setDefault, busy }: {
  row: Address; edit: () => void; remove: () => void; setDefault: (kind: "delivery" | "billing") => void; busy: boolean;
}) {
  const Icon = icons[row.type];
  const typeLabel = addressTypeNames[row.type];
  return <article className="@container flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-background shadow-sm">
    <header className="flex flex-wrap items-start justify-between gap-2.5 border-b border-border bg-muted/45 p-3.5 sm:px-4">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground"><Icon size={19} aria-hidden="true" /></span>
        <div className="min-w-0"><h2 className="break-words font-bold">{row.label || typeLabel}</h2>
          {row.label && row.label.trim().toLowerCase() !== typeLabel.toLowerCase() && <p className="text-xs text-muted-foreground">{typeLabel}</p>}
        </div>
      </div>
      {(row.defaultDelivery || row.defaultBilling) && <div className="flex flex-wrap gap-1.5">
        {row.defaultDelivery && <span className={"inline-flex items-center gap-1.5 " + tag}><Truck size={14} aria-hidden="true" />Default delivery</span>}
        {row.defaultBilling && <span className={"inline-flex items-center gap-1.5 " + tag}><ReceiptText size={14} aria-hidden="true" />Default billing</span>}
      </div>}
    </header>
    <div className="grid flex-1 gap-3 break-words p-3.5 sm:p-4 @min-[32rem]:grid-cols-2">
      <div className="min-w-0 space-y-1.5">
        <p className="font-semibold">{row.fullName}</p>{row.company && <p className="text-sm text-muted-foreground">{row.company}</p>}
        <p className="flex items-center gap-2 text-sm text-muted-foreground"><Phone size={15} className="shrink-0" aria-hidden="true" /><span className="break-all">{row.mobile}</span></p>
      </div>
      <div className="min-w-0 space-y-1">
        <FormattedAddress row={row} />
        {row.instructions && <p className="text-xs text-muted-foreground">{row.instructions}</p>}
      </div>
    </div>
    <footer className="flex flex-wrap items-center gap-2 border-t border-border px-3.5 py-2.5 sm:px-4">
      <Button variant="secondary" size="sm" disabled={busy} onClick={edit}><Pencil size={15} aria-hidden="true" />Edit</Button>
      {!row.defaultDelivery && <Button variant="ghost" size="sm" disabled={busy} onClick={() => setDefault("delivery")}>Set as Default Delivery</Button>}
      {!row.defaultBilling && <Button variant="ghost" size="sm" disabled={busy} onClick={() => setDefault("billing")}>Set as Default Billing</Button>}
      <Button className="ml-auto text-destructive" variant="ghost" size="sm" disabled={busy} onClick={remove}><Trash2 size={15} aria-hidden="true" />Remove</Button>
    </footer>
  </article>;
}

export function BillingProfileCard({ row, edit, remove, setDefault, busy }: {
  row: Business; edit: () => void; remove: () => void; setDefault: () => void; busy: boolean;
}) {
  return <article className="@container flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-background shadow-sm">
    <header className="flex flex-wrap items-start justify-between gap-2.5 border-b border-border bg-muted/45 p-3.5 sm:px-4">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground"><Building2 size={19} aria-hidden="true" /></span>
        <div className="min-w-0"><h2 className="break-words font-bold">{row.profileName}</h2><p className="break-words text-sm text-muted-foreground">{row.companyName}</p></div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {row.isDefault && <span className={tag}>Default profile</span>}
        <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-xs font-semibold">
          <ReceiptText size={14} aria-hidden="true" />{row.gstRegistration === "REGISTERED" ? "GST registration declared" : "Unregistered business"}
        </span>
      </div>
    </header>
    <div className="grid flex-1 gap-3 break-words p-3.5 sm:p-4 @min-[32rem]:grid-cols-2">
      <div className="min-w-0 space-y-1.5">
        <p className="font-semibold">{row.contactName}</p>
        <p className="flex items-center gap-2 text-sm text-muted-foreground"><Phone size={15} className="shrink-0" aria-hidden="true" /><span className="break-all">{row.mobile}</span></p>
        <p className="flex items-center gap-2 text-sm text-muted-foreground"><Mail size={15} className="shrink-0" aria-hidden="true" /><span className="break-all">{row.billingEmail}</span></p>
      </div>
      <div className="min-w-0 space-y-1.5">
        <FormattedAddress row={row.registeredAddress} />
        {row.gstin && <div><p className="font-mono text-sm">GSTIN {row.gstin}</p>
          <p className="text-xs text-muted-foreground">GSTIN format validated.</p></div>}
      </div>
    </div>
    <footer className="flex flex-wrap items-center gap-2 border-t border-border px-3.5 py-2.5 sm:px-4">
      <Button variant="secondary" size="sm" disabled={busy} onClick={edit}><Pencil size={15} aria-hidden="true" />Edit</Button>
      {!row.isDefault && <Button variant="ghost" size="sm" disabled={busy} onClick={setDefault}>Set as Default</Button>}
      <Button className="ml-auto text-destructive" variant="ghost" size="sm" disabled={busy} onClick={remove}><Trash2 size={15} aria-hidden="true" />Remove</Button>
    </footer>
  </article>;
}

export function AddressesPage({ owner }: { owner: string }) {
  const { checking, allowed, saved, mutation } = useCustomerRecords(owner);
  const [editor, setEditor] = useState<Address | "new" | null>(null);
  const toast = useNotice();
  if (checking) return <Loading />;
  if (!allowed) return <p role="alert">Sign in with your customer account to manage addresses.</p>;
  if (saved.isPending) return <Loading />;
  if (saved.isError) return <LoadError retry={() => void saved.refetch()} />;
  const busy = mutation.isPending;
  async function remove(row: Address) {
    if (!window.confirm("Remove this saved address?")) return;
    try {
      const result = await mutation.mutateAsync({ type: "addresses", method: "DELETE", suffix: "/" + row.id });
      toast.success("Address removed." + (result?.reassigned ? " The oldest remaining address is now the default." : "") +
        (result?.detachedProfiles ? " Business profiles kept their registered billing address." : ""));
    } catch (err) { toast.fail(err); }
  }
  return <div className="space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="space-y-1"><h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Your Addresses</h1>
        <p className="text-sm text-muted-foreground">{saved.data.length} {saved.data.length === 1 ? "saved address" : "saved addresses"}</p>
      </div>
      <Button disabled={busy || Boolean(editor)} onClick={() => setEditor("new")}><Plus size={18} aria-hidden="true" />Add address</Button>
    </header>
    {editor && <section className={panel + " shadow-sm"}>
      <h2 className="mb-4 text-xl font-bold">{editor === "new" ? "Add New Address" : "Edit Address"}</h2>
      <AddressForm key={editor === "new" ? "new" : editor.id} address={editor === "new" ? undefined : editor} close={() => setEditor(null)} busy={busy}
        save={async body => {
          await mutation.mutateAsync({ type: "addresses", method: editor === "new" ? "POST" : "PATCH",
            suffix: editor === "new" ? "" : "/" + editor.id, body });
          setEditor(null); toast.success("Address saved.");
        }} />
    </section>}
    {!saved.data.length && !editor && <div className={panel + " flex items-center gap-3"}>
      <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground"><MapPin size={20} aria-hidden="true" /></span>
      <div><h2 className="font-bold">No saved addresses</h2><p className="text-sm text-muted-foreground">Add your first address for checkout.</p></div>
    </div>}
    <div className={"grid gap-3 " + (saved.data.length > 1 ? "sm:grid-cols-2" : "")}>
      {saved.data.map(row => <AddressCard key={row.id} row={row} busy={busy || Boolean(editor)}
        edit={() => setEditor(row)} remove={() => void remove(row)} setDefault={kind => {
          void mutation.mutateAsync({ type: "addresses", method: "PATCH", suffix: "/" + row.id + "/default-" + kind })
            .then(() => toast.success("Default " + kind + " address updated."), toast.fail);
        }} />)}
    </div><Notice {...toast.notice} />
  </div>;
}

export function BillingPage({ owner }: { owner: string }) {
  const { checking, allowed, saved, profiles, mutation } = useCustomerRecords(owner);
  const [editor, setEditor] = useState<Business | "new" | null>(null);
  const toast = useNotice();
  if (checking) return <Loading />;
  if (!allowed) return <p role="alert">Sign in with your customer account to manage billing profiles.</p>;
  if (profiles.isPending) return <Loading />;
  if (profiles.isError) return <LoadError retry={() => void profiles.refetch()} />;
  const busy = mutation.isPending;
  async function remove(row: Business) {
    if (!window.confirm("Remove this business billing profile?")) return;
    try {
      const result = await mutation.mutateAsync({ type: "business", method: "DELETE", suffix: "/" + row.id });
      toast.success("Billing profile removed." + (result?.reassigned ? " The oldest remaining profile is now the default." : ""));
    } catch (err) { toast.fail(err); }
  }
  return <div className="space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="space-y-1"><h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Business Billing Profiles</h1>
        <p className="text-sm text-muted-foreground">{profiles.data.length} {profiles.data.length === 1 ? "saved profile" : "saved profiles"}</p>
      </div>
      <Button disabled={busy || Boolean(editor)} onClick={() => setEditor("new")}><Plus size={18} aria-hidden="true" />Add billing profile</Button>
    </header>
    {editor && <section className={panel + " shadow-sm"}>
      <h2 className="mb-4 text-xl font-bold">{editor === "new" ? "Add Business Billing Profile" : "Edit Billing Profile"}</h2>
      <BillingProfileForm key={editor === "new" ? "new" : editor.id} profile={editor === "new" ? undefined : editor}
        addresses={saved.data ?? []} close={() => setEditor(null)} busy={busy} save={async body => {
          await mutation.mutateAsync({ type: "business", method: editor === "new" ? "POST" : "PATCH",
            suffix: editor === "new" ? "" : "/" + editor.id, body });
          setEditor(null); toast.success("Billing profile saved.");
        }} />
      {saved.isError && <p className="mt-2 text-sm">Saved addresses could not be loaded. You can enter a separate address.</p>}
    </section>}
    {!profiles.data.length && !editor && <div className={panel + " flex items-start gap-3"}>
      <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground"><Building2 size={20} aria-hidden="true" /></span>
      <div><h2 className="font-bold">No business billing profiles</h2>
        <p className="text-sm text-muted-foreground">Save your company and GST details for business checkout.</p>
        <Link className="mt-2 inline-block text-sm font-semibold text-primary" href="/account/addresses">Manage saved addresses</Link>
      </div>
    </div>}
    <div className={"grid gap-3 " + (profiles.data.length > 1 ? "sm:grid-cols-2" : "")}>
      {profiles.data.map(row => <BillingProfileCard key={row.id} row={row} busy={busy || Boolean(editor)} edit={() => setEditor(row)}
        remove={() => void remove(row)} setDefault={() => {
          void mutation.mutateAsync({ type: "business", method: "PATCH", suffix: "/" + row.id + "/default" })
            .then(() => toast.success("Default billing profile updated."), toast.fail);
        }} />)}
    </div><Notice {...toast.notice} />
  </div>;
}
