"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useForm, useWatch, type FieldValues, type Path, type UseFormReturn } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { addressInput, addressType, businessInput, individualBillingInput, registration, registrationError, states, storedAddressFields,
  type Address, type Business } from "./model";
import { z } from "zod";

export const addressTypeNames = { HOME: "Home", OFFICE: "Office", FACTORY: "Factory", WAREHOUSE: "Warehouse", OTHER: "Other" };
const inputStyle = "mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm";
const grid = "grid gap-4 sm:grid-cols-2";
const blankLocation = { line1: "", line2: "", locality: "", landmark: "", city: "", district: "", stateCode: "", pinCode: "", countryCode: "IN" as const };
type Location = typeof blankLocation;
type AddressDraft = Location & {
  fullName: string; mobile: string; alternateMobile: string; company: string; label: string; instructions: string;
  type: z.infer<typeof addressType>; defaultDelivery: boolean; defaultBilling: boolean;
};
type BillingDraft = {
  profileName: string; companyName: string; tradeName: string; gstRegistration: z.infer<typeof registration>;
  gstin: string; website: string; contactName: string; designation: string; billingEmail: string; accountsEmail: string;
  mobile: string; alternateMobile: string; isDefault: boolean; mode: "saved" | "manual" | "existing"; savedId: string; location: Location;
};
const labelText = (label: string, required?: boolean) => label + (required ? " *" : "");

function Field<T extends FieldValues>({ form, name, label, required, type, children, numeric }: {
  form: UseFormReturn<T>; name: Path<T>; label: string; required?: boolean; type?: string; children?: ReactNode; numeric?: boolean;
}) {
  const error = form.getFieldState(name, form.formState).error?.message;
  const description = String(name).replaceAll(".", "-") + "-error";
  const props = { ...form.register(name), className: inputStyle, "aria-required": required, "aria-invalid": Boolean(error), "aria-describedby": error ? description : undefined };
  return <label className="block text-sm font-semibold">
    {labelText(label, required)}
    {children ? <select {...props}>{children}</select>
      : <input {...props} type={type ?? "text"} inputMode={numeric ? "numeric" : undefined} />}
    {error && <span id={description} className="mt-1 block text-xs font-medium text-destructive">{error}</span>}
  </label>;
}
function Check<T extends FieldValues>({ form, name, label }: { form: UseFormReturn<T>; name: Path<T>; label: string }) {
  return <label className="flex items-start gap-2 text-sm"><input type="checkbox" {...form.register(name)} className="mt-1" />{label}</label>;
}

export function AddressSelector({ addresses, value, onChange, label = "Saved address" }: {
  addresses: Address[]; value: string; onChange: (id: string) => void; label?: string;
}) {
  return <label className="block text-sm font-semibold">{label}
    <select className={inputStyle} value={value} onChange={event => onChange(event.target.value)}>
      <option value="">Choose an address</option>
      {addresses.map(row => <option key={row.id} value={row.id}>{row.label || addressTypeNames[row.type]} · {row.fullName} · {row.city} {row.pinCode}</option>)}
    </select>
  </label>;
}
export function BillingProfileSelector({ profiles, value, onChange }: { profiles: Business[]; value: string; onChange: (id: string) => void }) {
  return <label className="block text-sm font-semibold">Business billing profile
    <select className={inputStyle} value={value} onChange={event => onChange(event.target.value)}>
      <option value="">Choose a billing profile</option>{profiles.map(row => <option key={row.id} value={row.id}>{row.profileName} · {row.companyName}</option>)}
    </select>
  </label>;
}
export function PurchaseTypeSelector({ value, onChange }: { value: "INDIVIDUAL" | "BUSINESS"; onChange: (value: "INDIVIDUAL" | "BUSINESS") => void }) {
  return <fieldset className="flex flex-wrap gap-4 text-sm">
    <legend className="mb-2 font-semibold">Purchase type</legend>
    <label className="flex gap-2"><input type="radio" checked={value === "INDIVIDUAL"} onChange={() => onChange("INDIVIDUAL")} />Individual purchase</label>
    <label className="flex gap-2"><input type="radio" checked={value === "BUSINESS"} onChange={() => onChange("BUSINESS")} />Business purchase</label>
  </fieldset>;
}

function LocationFields<T extends FieldValues>({ form, field, business = false }: {
  form: UseFormReturn<T>; field: (name: keyof Location) => Path<T>; business?: boolean;
}) {
  return <div className={grid}>
    <Field form={form} name={field("line1")} label="House, building or plot number" required />
    <Field form={form} name={field("line2")} label={business ? "Address line 2" : "Street or road"} required={!business} />
    <Field form={form} name={field("locality")} label="Area, locality or industrial estate" required={!business} />
    <Field form={form} name={field("landmark")} label="Landmark" />
    <Field form={form} name={field("city")} label="City or town" required />
    <Field form={form} name={field("district")} label="District" />
    <Field form={form} name={field("stateCode")} label="State or union territory" required>
      <option value="">Select a state</option>{states.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
    </Field>
    <Field form={form} name={field("pinCode")} label="PIN code" numeric required />
    <div className="text-sm"><strong>Country</strong><p className="mt-1">India</p></div>
  </div>;
}

function useFormGuard(dirty: boolean, close: () => void) {
  useEffect(() => {
    if (!dirty) return;
    const warning = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    const leaving = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!link || event.defaultPrevented || event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (!window.confirm("Discard your unsaved changes?")) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", warning);
    document.addEventListener("click", leaving, true);
    return () => {
      window.removeEventListener("beforeunload", warning);
      document.removeEventListener("click", leaving, true);
    };
  }, [dirty]);
  return () => { if (!dirty || window.confirm("Discard your unsaved changes?")) close(); };
}

type FormProps = { close: () => void; busy: boolean };
function Footer({ close, busy, label, error }: FormProps & { label: string; error?: string }) {
  return <div className="flex flex-wrap items-center gap-3 border-t pt-4">
    <Button type="submit" disabled={busy}>{busy ? "Saving…" : label}</Button>
    <Button variant="secondary" disabled={busy} onClick={close}>Cancel</Button>
    {error && <p role="alert" className="w-full text-sm text-destructive">{error}</p>}
  </div>;
}

export function AddressForm({ address, close, busy, save }: FormProps & { address?: Address; save: (value: z.output<typeof addressInput>) => Promise<void> }) {
  const [error, setError] = useState("");
  const form = useForm<AddressDraft>({ defaultValues: {
    ...(address ? storedAddressFields(address) : blankLocation), fullName: address?.fullName ?? "", mobile: address?.mobile ?? "",
    alternateMobile: address?.alternateMobile ?? "", company: address?.company ?? "", label: address?.label ?? "",
    instructions: address?.instructions ?? "", type: address?.type ?? "HOME",
    defaultDelivery: address?.defaultDelivery ?? false, defaultBilling: address?.defaultBilling ?? false,
  } });
  const cancel = useFormGuard(form.formState.isDirty, close);
  return <form noValidate className="space-y-5" onSubmit={form.handleSubmit(async draft => {
    setError(""); form.clearErrors();
    const result = addressInput.safeParse(draft);
    if (!result.success) {
      for (const issue of result.error.issues) form.setError(issue.path[0] as Path<AddressDraft>, { message: issue.message });
      return;
    }
    try { await save(result.data); } catch (cause) { setError(cause instanceof Error ? cause.message : "The address could not be saved."); }
  })}>
    <fieldset><legend className="mb-3 font-semibold">Contact information</legend><div className={grid}>
      <Field form={form} name="fullName" label="Full name" required />
      <Field form={form} name="mobile" label="Mobile number" type="tel" required />
      <Field form={form} name="alternateMobile" label="Alternate mobile number" type="tel" />
      <Field form={form} name="company" label="Company name" />
    </div></fieldset>
    <fieldset><legend className="mb-3 font-semibold">Delivery address</legend><LocationFields form={form} field={name => name} /></fieldset>
    <fieldset><legend className="mb-3 font-semibold">Address preferences</legend><div className={grid}>
      <Field form={form} name="type" label="Address type" required>
        {addressType.options.map(type => <option key={type} value={type}>{addressTypeNames[type]}</option>)}
      </Field>
      <Field form={form} name="label" label="Custom label" />
      <Field form={form} name="instructions" label="Delivery instructions" />
      {address?.defaultDelivery ? <p className="text-sm text-primary">Current default delivery address</p>
        : <Check form={form} name="defaultDelivery" label="Make this my default delivery address" />}
      {address?.defaultBilling ? <p className="text-sm text-primary">Current default billing address</p>
        : <Check form={form} name="defaultBilling" label="Make this my default billing address" />}
    </div></fieldset>
    <Footer close={cancel} busy={busy} error={error} label="Save address" />
  </form>;
}

export function BillingProfileForm({ profile, addresses, close, busy, save }: FormProps & {
  profile?: Business; addresses: Address[];
  save: (value: Omit<z.output<typeof businessInput>, "address"> & { address?: z.output<typeof businessInput>["address"] }) => Promise<void>;
}) {
  const [error, setError] = useState("");
  const form = useForm<BillingDraft>({ defaultValues: {
    profileName: profile?.profileName ?? "", companyName: profile?.companyName ?? "", tradeName: profile?.tradeName ?? "",
    gstRegistration: profile?.gstRegistration ?? "UNREGISTERED", gstin: profile?.gstin ?? "", website: profile?.website ?? "",
    contactName: profile?.contactName ?? "", designation: profile?.designation ?? "", billingEmail: profile?.billingEmail ?? "",
    accountsEmail: profile?.accountsEmail ?? "", mobile: profile?.mobile ?? "", alternateMobile: profile?.alternateMobile ?? "",
    isDefault: profile?.isDefault ?? false, mode: profile ? "existing" : "manual", savedId: profile?.savedAddressId ?? "",
    location: profile ? storedAddressFields(profile.registeredAddress) : blankLocation,
  } });
  const [mode, gstRegistration, savedId] = useWatch({ control: form.control, name: ["mode", "gstRegistration", "savedId"] });
  const cancel = useFormGuard(form.formState.isDirty, close);
  return <form noValidate className="space-y-5" onSubmit={form.handleSubmit(async draft => {
    setError(""); form.clearErrors();
    const { mode, savedId, location, ...fields } = draft;
    const selected = addresses.find(row => row.id === savedId);
    if (mode === "saved" && !selected) { setError("Choose one of your saved addresses."); return; }
    const details = mode === "existing" && profile ? profile.registeredAddress : location;
    const choice = mode === "saved" ? { mode: "saved", id: savedId } : { mode: "manual", details };
    const result = businessInput.safeParse({ ...fields, gstin: fields.gstRegistration === "REGISTERED" ? fields.gstin : null, address: choice });
    if (!result.success) {
      for (const issue of result.error.issues) {
        if (issue.path[0] === "address" && issue.path[1] === "details") form.setError(("location." + String(issue.path[2])) as Path<BillingDraft>, { message: issue.message });
        else form.setError(issue.path[0] as Path<BillingDraft>, { message: issue.message });
      }
      return;
    }
    const gstIssue = registrationError(result.data.gstRegistration, result.data.gstin, mode === "saved" ? selected?.stateCode : details.stateCode);
    if (gstIssue) { form.setError("gstin", { message: gstIssue }); return; }
    try {
      const { address, ...values } = result.data;
      await save(mode === "existing" ? values : { ...values, address });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The profile could not be saved."); }
  })}>
    <fieldset><legend className="mb-3 font-semibold">Company information</legend><div className={grid}>
      <Field form={form} name="profileName" label="Billing profile name" required />
      <Field form={form} name="companyName" label="Registered company name" required />
      <Field form={form} name="tradeName" label="Trade name" />
      <Field form={form} name="website" label="Company website" type="url" />
      <Field form={form} name="gstRegistration" label="GST registration status" required>
        <option value="UNREGISTERED">Unregistered business</option><option value="REGISTERED">GST registered business</option>
      </Field>
      {gstRegistration === "REGISTERED" && <div>
        <Field form={form} name="gstin" label="GSTIN" required />
        <p className="mt-1 text-xs text-muted-foreground">Format and state are checked locally. Government registration verification is unavailable.</p>
      </div>}
    </div></fieldset>
    <fieldset><legend className="mb-3 font-semibold">Billing contact</legend><div className={grid}>
      <Field form={form} name="contactName" label="Contact person" required />
      <Field form={form} name="designation" label="Designation" />
      <Field form={form} name="billingEmail" label="Billing email" type="email" required />
      <Field form={form} name="accountsEmail" label="Accounts email" type="email" />
      <Field form={form} name="mobile" label="Contact mobile number" type="tel" required />
      <Field form={form} name="alternateMobile" label="Alternate contact number" type="tel" />
    </div></fieldset>
    <fieldset className="space-y-3"><legend className="mb-3 font-semibold">Registered billing address</legend>
      <Field form={form} name="mode" label="Address source">
        {profile && <option value="existing">Keep current registered address</option>}
        <option value="manual">Enter separate registered address</option>
        <option value="saved" disabled={!addresses.length}>Copy one of my saved addresses</option>
      </Field>
      {mode === "manual" && <LocationFields form={form} field={name => `location.${name}` as const} business />}
      {mode === "saved" && <AddressSelector addresses={addresses} value={savedId} onChange={value => form.setValue("savedId", value, { shouldDirty: true })} />}
      {mode === "existing" && profile && <p className="text-sm text-muted-foreground">{profile.registeredAddress.line1}, {profile.registeredAddress.city} {profile.registeredAddress.pinCode}</p>}
      {mode === "saved" && <p className="text-xs text-muted-foreground">The profile keeps a copy of the selected address.</p>}
    </fieldset>
    {profile?.isDefault ? <p className="text-sm text-primary">Current default billing profile</p>
      : <Check form={form} name="isDefault" label="Make this my default business billing profile" />}
    <Footer close={cancel} busy={busy} error={error} label="Save billing profile" />
  </form>;
}

type IndividualDraft = { fullName: string; billingEmail: string; mobile: string; savedId: string; mode: "saved" | "manual"; location: Location };

export function IndividualBillingForm({ addresses, initial, close, busy, save }: FormProps & {
  addresses: Address[]; initial?: Partial<Pick<IndividualDraft, "fullName" | "billingEmail" | "mobile">>;
  save: (value: z.output<typeof individualBillingInput>) => Promise<void>;
}) {
  const [error, setError] = useState("");
  const form = useForm<IndividualDraft>({ defaultValues: {
    fullName: initial?.fullName ?? "", billingEmail: initial?.billingEmail ?? "", mobile: initial?.mobile ?? "",
    mode: addresses.length ? "saved" : "manual",
    savedId: addresses.find(address => address.defaultBilling)?.id ?? "", location: blankLocation,
  } });
  const [mode, savedId] = useWatch({ control: form.control, name: ["mode", "savedId"] });
  const cancel = useFormGuard(form.formState.isDirty, close);
  return <form noValidate className="space-y-4" onSubmit={form.handleSubmit(async draft => {
    setError(""); form.clearErrors();
    const { mode, savedId, location, ...contact } = draft;
    if (mode === "saved" && !addresses.some(row => row.id === savedId)) { setError("Choose one of your saved addresses."); return; }
    const address = mode === "saved" ? { mode, id: savedId } : { mode, details: location };
    const result = individualBillingInput.safeParse({ ...contact, address });
    if (!result.success) {
      for (const issue of result.error.issues) {
        const field = issue.path[0] === "address" ? "location." + String(issue.path[2]) : String(issue.path[0]);
        form.setError(field as Path<IndividualDraft>, { message: issue.message });
      }
      return;
    }
    try { await save(result.data); } catch (cause) { setError(cause instanceof Error ? cause.message : "The billing details could not be saved."); }
  })}>
    <div className={grid}>
      <Field form={form} name="fullName" label="Full name" required />
      <Field form={form} name="billingEmail" label="Billing email" type="email" required />
      <Field form={form} name="mobile" label="Mobile number" type="tel" required />
      <Field form={form} name="mode" label="Billing address">
        <option value="saved" disabled={!addresses.length}>Use a saved address</option>
        <option value="manual">Enter a separate billing address</option>
      </Field>
    </div>
    {mode === "saved" ? <AddressSelector addresses={addresses} value={savedId} onChange={id => form.setValue("savedId", id, { shouldDirty: true })} />
      : <LocationFields form={form} field={name => `location.${name}` as const} business />}
    <Footer close={cancel} busy={busy} error={error} label="Use billing details" />
  </form>;
}
