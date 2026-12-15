"use client";

import Link from "next/link";
import { Building2, Factory, Home, MapPin, Plus, Warehouse } from "lucide-react";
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
  return <article className={panel + " flex flex-col gap-3"}>
    <div className="flex items-start gap-3">
      <span className="rounded-lg bg-muted p-2 text-primary"><Icon size={20} aria-hidden="true" /></span>
      <div><h2 className="font-bold">{row.label || addressTypeNames[row.type]}</h2><p className="text-xs text-muted-foreground">{addressTypeNames[row.type]}</p></div>
    </div>
    <div className="flex flex-wrap gap-2">
      {row.defaultDelivery && <span className={tag}>Default delivery</span>}
      {row.defaultBilling && <span className={tag}>Default billing</span>}
    </div>
    <div className="space-y-1">
      <p className="font-semibold">{row.fullName}</p>{row.company && <p className="text-sm">{row.company}</p>}
      <FormattedAddress row={row} /><p className="text-sm">Mobile {row.mobile}</p>
      {row.instructions && <p className="text-xs text-muted-foreground">{row.instructions}</p>}
    </div>
    <div className="mt-auto flex flex-wrap gap-2 pt-2">
      <Button variant="secondary" size="sm" disabled={busy} onClick={edit}>Edit</Button>
      <Button variant="ghost" size="sm" disabled={busy} onClick={remove}>Remove</Button>
      {!row.defaultDelivery && <Button variant="ghost" size="sm" disabled={busy} onClick={() => setDefault("delivery")}>Set as Default Delivery</Button>}
      {!row.defaultBilling && <Button variant="ghost" size="sm" disabled={busy} onClick={() => setDefault("billing")}>Set as Default Billing</Button>}
    </div>
  </article>;
}

export function BillingProfileCard({ row, edit, remove, setDefault, busy }: {
  row: Business; edit: () => void; remove: () => void; setDefault: () => void; busy: boolean;
}) {
  return <article className={panel + " flex flex-col gap-3"}>
    <div className="flex items-start gap-3">
      <span className="rounded-lg bg-muted p-2 text-primary"><Building2 size={20} aria-hidden="true" /></span>
      <div className="min-w-0"><h2 className="break-words font-bold">{row.profileName}</h2><p className="text-sm text-muted-foreground">{row.companyName}</p></div>
    </div>
    <div className="flex flex-wrap gap-2">
      {row.isDefault && <span className={tag}>Default profile</span>}
      <span className={tag}>{row.gstRegistration === "REGISTERED" ? "GST registration declared" : "Unregistered business"}</span>
    </div>
    <div className="space-y-1">
      {row.gstin && <><p className="font-mono text-sm">{row.gstin}</p>
        <p className="text-xs text-muted-foreground">Format validated. Government registration verification was not performed.</p></>}
      <FormattedAddress row={row.registeredAddress} />
      <p className="text-sm">{row.contactName} · {row.mobile}</p>
      <p className="break-all text-sm text-muted-foreground">{row.billingEmail}</p>
    </div>
    <div className="mt-auto flex flex-wrap gap-2 pt-2">
      <Button variant="secondary" size="sm" disabled={busy} onClick={edit}>Edit</Button>
      <Button variant="ghost" size="sm" disabled={busy} onClick={remove}>Remove</Button>
      {!row.isDefault && <Button variant="ghost" size="sm" disabled={busy} onClick={setDefault}>Set as Default</Button>}
    </div>
  </article>;
}

function AddCard({ onClick, label }: { onClick: () => void; label: string }) {
  return <button className="grid min-h-32 place-content-center justify-items-center gap-2 rounded-xl border border-dashed border-primary/50 bg-background p-5 text-sm font-bold text-primary hover:bg-accent"
    onClick={onClick}><Plus aria-hidden="true" size={24} />{label}</button>;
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
    {editor && <section className={panel}>
      <h2 className="mb-4 text-xl font-bold">{editor === "new" ? "Add New Address" : "Edit Address"}</h2>
      <AddressForm key={editor === "new" ? "new" : editor.id} address={editor === "new" ? undefined : editor} close={() => setEditor(null)} busy={busy}
        save={async body => {
          await mutation.mutateAsync({ type: "addresses", method: editor === "new" ? "POST" : "PATCH",
            suffix: editor === "new" ? "" : "/" + editor.id, body });
          setEditor(null); toast.success("Address saved.");
        }} />
    </section>}
    {!saved.data.length && !editor && <div className={panel}><h2 className="font-bold">No saved addresses</h2>
      <p className="mt-1 text-sm text-muted-foreground">Add a delivery address to make future purchases faster and easier.</p></div>}
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {!editor && <AddCard label="Add New Address" onClick={() => setEditor("new")} />}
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
    {editor && <section className={panel}>
      <h2 className="mb-4 text-xl font-bold">{editor === "new" ? "Add Business Billing Profile" : "Edit Billing Profile"}</h2>
      <BillingProfileForm key={editor === "new" ? "new" : editor.id} profile={editor === "new" ? undefined : editor}
        addresses={saved.data ?? []} close={() => setEditor(null)} busy={busy} save={async body => {
          await mutation.mutateAsync({ type: "business", method: editor === "new" ? "POST" : "PATCH",
            suffix: editor === "new" ? "" : "/" + editor.id, body });
          setEditor(null); toast.success("Billing profile saved.");
        }} />
      {saved.isError && <p className="mt-2 text-sm">Saved addresses could not be loaded. You can enter a separate address.</p>}
    </section>}
    {!profiles.data.length && !editor && <div className={panel}><h2 className="font-bold">No business billing profiles</h2>
      <p className="mt-1 text-sm text-muted-foreground">Save your company and GST details for convenient business purchases and future GST invoices.</p>
      <Link className="mt-2 inline-block text-sm font-semibold text-primary" href="/account/addresses">Manage saved addresses</Link>
    </div>}
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {!editor && <AddCard label="Add Business Billing Profile" onClick={() => setEditor("new")} />}
      {profiles.data.map(row => <BillingProfileCard key={row.id} row={row} busy={busy || Boolean(editor)} edit={() => setEditor(row)}
        remove={() => void remove(row)} setDefault={() => {
          void mutation.mutateAsync({ type: "business", method: "PATCH", suffix: "/" + row.id + "/default" })
            .then(() => toast.success("Default billing profile updated."), toast.fail);
        }} />)}
    </div><Notice {...toast.notice} />
  </div>;
}
