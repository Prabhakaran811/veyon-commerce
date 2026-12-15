"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/page-state";
import { Modal } from "@/features/catalog/admin-editor";
import { AdminBreadcrumb } from "@/features/catalog/admin-taxonomy";
import { withAccess } from "@/features/catalog/catalog-client";
import { inputStyle, publicCategoriesKey, adminCatalogKey } from "@/features/catalog/taxonomy";
import { brandsKey } from "@/features/brands/model";
import { getApiData, mutateApiData } from "@/services/api";
import { ProductMedia } from "./admin-media";
import { Availability, ProductImage, ProductPrice } from "./card";
import { adminProductSchema, optionsSchema, productKey, productSlug, statuses, stock, stockLabels, templateSchema, types, units,
  type AdminProduct, type ProductOptions, type TemplateField } from "./model";

const fields = [
  "name", "slug", "sku", "mpn", "model", "series", "country", "shortDescription", "description",
  "categoryId", "subcategoryId", "brandId", "condition", "mrp", "sellingPrice", "offerPrice", "offerStart", "offerEnd", "gstRate", "hsn",
  "unit", "dispatch", "availability", "weight", "packageWeight", "weightUnit", "length", "width", "height", "dimensionUnit",
  "warrantyDuration", "warrantyType", "warrantyDescription", "packageContents", "returnPolicy", "status", "metaTitle", "metaDescription", "keywords",
] as const;
const numbers = ["quantity", "lowStock", "minOrder", "maxOrder", "increment", "displayOrder"] as const;
const flags = ["offerEnabled", "priceIncludesGst", "rfqOnly", "trackStock", "allowBackorder", "returnEligible", "active", "featured", "newArrival", "bestSeller"] as const;
type TextField = typeof fields[number];
type NumberField = typeof numbers[number];
type Flag = typeof flags[number];
type Spec = Omit<z.infer<typeof import("./model").adminSpec>, "id">;
type Form = Record<TextField | NumberField, string> & Record<Flag, boolean>;
type ProductStatus = typeof statuses[number];
const specValues = (spec: Spec): Spec => ({
  group: spec.group, name: spec.name, unit: spec.unit, value: spec.value, type: spec.type,
  filterable: spec.filterable, position: spec.position,
});
const sections = ["Basic information", "Pricing and offers", "Inventory", "Images", "Specifications", "Documents", "Shipping and warranty", "Visibility and SEO"];
const defaultText: Partial<Form> = {
  condition: "NEW", unit: "PIECE", availability: "ON_REQUEST", status: "DRAFT",
  gstRate: "0", quantity: "0", lowStock: "5", minOrder: "1", increment: "1", displayOrder: "0",
};
function localDate(value: string) {
  if (!value) return "";
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
function defaults(item?: AdminProduct): Form {
  const values = Object.fromEntries([...fields, ...numbers].map(key => {
    const value = key === "categoryId" ? item?.subcategory?.category.id : item?.[key];
    return [key, value == null ? defaultText[key] ?? "" : String(value)];
  })) as Record<TextField | NumberField, string>;
  values.offerStart = localDate(values.offerStart);
  values.offerEnd = localDate(values.offerEnd);
  return { ...values, ...Object.fromEntries(flags.map(key => [key, item?.[key] ?? ["active", "trackStock", "priceIncludesGst"].includes(key)])) } as Form;
}

const optional = ["mpn", "model", "series", "country", "shortDescription", "description", "categoryId", "subcategoryId", "brandId",
  "mrp", "sellingPrice", "offerPrice", "hsn", "dispatch", "weight", "packageWeight", "weightUnit", "length", "width", "height",
  "dimensionUnit", "warrantyDuration", "warrantyType", "warrantyDescription", "packageContents", "returnPolicy", "metaTitle", "metaDescription", "keywords"] as const;
const moneyPattern = /^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/;
function toBody(values: Form, status: ProductStatus, specs: Spec[], existing: boolean) {
  return {
    ...values, ...Object.fromEntries(optional.map(key => [key, values[key] || null])),
    ...Object.fromEntries(numbers.map(key => [key, values[key] === "" && key === "maxOrder" ? null : Number(values[key])])),
    ...(existing ? { quantity: undefined, lowStock: undefined } : {}),
    slug: values.slug || undefined, sku: values.sku || undefined, status,
    offerStart: values.offerStart ? new Date(values.offerStart).toISOString() : null,
    offerEnd: values.offerEnd ? new Date(values.offerEnd).toISOString() : null,
    specifications: specs.filter(spec => spec.name.trim() || spec.value.trim()),
  };
}

export function useProductOptions() {
  return useQuery({
    queryKey: [...productKey, "admin", "options"], retry: false,
    queryFn: async () => (await withAccess(() => getApiData("/admin/products/options", optionsSchema))).data,
  });
}

export function ProductEditorPage({ id }: { id?: string }) {
  const options = useProductOptions();
  const item = useQuery({
    queryKey: [...productKey, "admin", "detail", id], enabled: Boolean(id), retry: false,
    queryFn: async () => (await withAccess(() => getApiData("/admin/products/" + id, adminProductSchema))).data,
  });
  if (options.isError || (id && item.isError)) return <ErrorState retry={() => { void options.refetch(); if (id) void item.refetch(); }} />;
  if (!options.data || (id && !item.data)) return <div className="h-48 animate-pulse rounded-xl bg-muted" role="status" aria-label="Loading product editor" />;
  return <ProductEditor key={id ?? "new"} options={options.data} item={item.data} refresh={() => { if (id) void item.refetch(); }} />;
}

function RichDescription({ value, changed }: { value: string; changed: (value: string) => void }) {
  const initial = useRef(value);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (box.current) box.current.innerHTML = initial.current;
  }, []);
  function format(command: string, argument?: string) {
    box.current?.focus();
    document.execCommand(command, false, argument);
    if (box.current) changed(box.current.innerHTML);
  }
  return <section className="space-y-2">
    <p id="product-rich-label" className="text-sm font-medium">Detailed product description</p>
    <div role="toolbar" aria-label="Description formatting" className="flex flex-wrap gap-2">
      {[["Bold", "bold", ""], ["Italic", "italic", ""], ["Bullets", "insertUnorderedList", ""], ["Numbered list", "insertOrderedList", ""], ["Heading", "formatBlock", "h2"]].map(([label, cmd, arg]) =>
        <Button key={label} variant="secondary" onMouseDown={event => event.preventDefault()} onClick={() => format(cmd, arg)}>{label}</Button>)}
    </div>
    <div ref={box} role="textbox" aria-labelledby="product-rich-label" aria-multiline="true"
      contentEditable suppressContentEditableWarning className={inputStyle + " min-h-36 [&_ul]:ml-5 [&_ul]:list-disc [&_ol]:ml-5 [&_ol]:list-decimal [&_h2]:font-bold"}
      onPaste={event => { event.preventDefault(); format("insertText", event.clipboardData.getData("text/plain")); }}
      onDrop={event => event.preventDefault()}
      onInput={event => changed(event.currentTarget.innerHTML)} />
  </section>;
}

function ProductEditor({ item, options, refresh }: { item?: AdminProduct; options: ProductOptions; refresh: () => void }) {
  const router = useRouter();
  const queries = useQueryClient();
  const [section, setSection] = useState(0);
  const [manualSlug, setManualSlug] = useState(Boolean(item));
  const [preview, setPreview] = useState(false);
  const [notice, setNotice] = useState("");
  const [specs, setSpecs] = useState<Spec[]>(() => item?.specifications.map(specValues) ?? []);
  const [specDirty, setSpecDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const { register, getValues, setValue, setError, clearErrors, trigger, reset, control, formState: { errors, isDirty } } =
    useForm<Form>({ defaultValues: defaults(item) });
  const subcategory = useWatch({ control, name: "subcategoryId" });
  const category = useWatch({ control, name: "categoryId" });
  const current = useWatch({ control, name: ["status", "name", "mpn", "rfqOnly", "trackStock"] });
  const dirty = isDirty || specDirty;
  const templates = useQuery({
    queryKey: [...productKey, "templates", subcategory], enabled: Boolean(subcategory),
    queryFn: async () => (await withAccess(() => getApiData("/admin/specification-templates?subcategoryId=" + subcategory, z.array(templateSchema)))).data,
    retry: false,
  });
  const fields = templates.data?.[0]?.fields ?? [];
  const activeCategory = options.categories.find(candidate => candidate.id === category);

  useEffect(() => {
    if (!dirty) return;
    const guard = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    function links(event: MouseEvent) {
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (link && !window.confirm("Leave without saving product changes?")) { event.preventDefault(); event.stopPropagation(); }
    }
    window.addEventListener("beforeunload", guard);
    document.addEventListener("click", links, true);
    return () => { window.removeEventListener("beforeunload", guard); document.removeEventListener("click", links, true); };
  }, [dirty]);

  function reload() {
    void queries.invalidateQueries({ queryKey: productKey });
    void queries.invalidateQueries({ queryKey: publicCategoriesKey });
    void queries.invalidateQueries({ queryKey: adminCatalogKey });
    void queries.invalidateQueries({ queryKey: brandsKey });
    refresh();
  }
  async function save(status: ProductStatus) {
    setNotice(""); clearErrors(); setSaving(true);
    try {
      const values = getValues();
      if (!values.name.trim()) { setSection(0); setError("name", { message: "Enter a product name." }); return; }
      if (!await trigger()) return;
      const { data } = await withAccess(() => mutateApiData("/admin/products" + (item ? "/" + item.id : ""), item ? "PATCH" : "POST",
        toBody(values, status, specs, Boolean(item)), adminProductSchema));
      reset(defaults(data));
      setSpecs(data.specifications.map(specValues));
      setSpecDirty(false); setManualSlug(true);
      setNotice(status === "PUBLISHED" ? "Product published." : "Product saved.");
      reload();
      if (!item) router.replace("/admin/products/" + data.id);
    } catch (error) {
      setError("root", { message: error instanceof Error ? error.message : "Could not save the product." });
    } finally { setSaving(false); }
  }

  const text = (key: TextField, label: string, config: { max?: number; type?: string; decimal?: boolean } = {}) => (
    <label className="grid gap-1 text-sm font-medium">{label}
      <input className={inputStyle} type={config.type ?? "text"} inputMode={config.decimal ? "decimal" : undefined}
        maxLength={config.max ?? 160} aria-invalid={Boolean(errors[key])}
        {...register(key, {
          pattern: config.decimal ? { value: moneyPattern, message: "Enter a non-negative amount with up to two decimals." } : undefined,
          onChange: event => {
            if (key === "slug") setManualSlug(true);
            if (key === "name" && !manualSlug) setValue("slug", productSlug(event.target.value), { shouldDirty: true });
          },
        })} />
      {errors[key] && <span role="alert" className="text-destructive">{errors[key]?.message}</span>}
    </label>
  );
  const textarea = (key: TextField, label: string, maxLength: number) => <label className="grid gap-1 text-sm font-medium">{label}
    <textarea rows={3} maxLength={maxLength} className={inputStyle} {...register(key)} />
  </label>;
  const integer = (key: NumberField, label: string, min = 0) => <label className="grid gap-1 text-sm font-medium">{label}
    <input type="number" min={min} max={1000000000} className={inputStyle} readOnly={Boolean(item && (key === "quantity" || key === "lowStock"))} {...register(key)} />
  </label>;
  const checkbox = (key: Flag, label: string) => <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" {...register(key)} />{label}</label>;
  const select = (key: TextField, label: string, choices: readonly (readonly [string, string])[]) => <label className="grid gap-1 text-sm font-medium">{label}
    <select className={inputStyle} {...register(key, { onChange: () => {
      if (key === "categoryId") setValue("subcategoryId", "", { shouldDirty: true });
    } })}>{choices.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
  </label>;
  const optionsFor = (items: { id: string; name: string; active: boolean }[]) =>
    [["", "Select an option"], ...items.map(item => [item.id, item.name + (item.active ? "" : " (inactive)")] as const)] as const;

  function editSpec(index: number, update: Partial<Spec>) {
    setSpecs(items => items.map((item, at) => at === index ? { ...item, ...update } : item)); setSpecDirty(true);
  }
  function loadField(field: TemplateField, value: string) {
    setSpecs(items => [...items, specValues({ ...field, value })]); setSpecDirty(true);
  }
  const matches = (a: Pick<Spec, "group" | "name" | "unit">, b: Pick<Spec, "group" | "name" | "unit">) =>
    [a.group, a.name, a.unit ?? ""].map(v => v.trim().toLowerCase()).join("|") === [b.group, b.name, b.unit ?? ""].map(v => v.trim().toLowerCase()).join("|");

  return <div className="space-y-4">
    <AdminBreadcrumb current={item ? item.name : "Add product"} />
    <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold">{item ? "Edit product" : "Add product"}</h1>
      <Button variant="secondary" onClick={() => setPreview(true)}>Product preview</Button></div>
    <nav aria-label="Product form sections" className="flex flex-wrap gap-2">
      {sections.map((label, index) => <Button key={label} variant={section === index ? "default" : "secondary"} aria-current={section === index ? "step" : undefined} onClick={() => setSection(index)}>{label}</Button>)}
    </nav>
    <div className="space-y-5 rounded-xl border border-border bg-background p-5 sm:p-7">
      <h2 className="text-xl font-semibold">{sections[section]}</h2>
      {section === 0 && <>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {text("name", "Product name", { max: 200 })}{text("slug", "Slug", { max: 120 })}{text("sku", "SKU (optional on create)", { max: 80 })}
          {select("categoryId", "Main category", optionsFor(options.categories))}
          {select("subcategoryId", "Subcategory", optionsFor(activeCategory?.subcategories ?? []))}
          {select("brandId", "Brand", optionsFor(options.brands))}
          {text("mpn", "Manufacturer part number")}{text("model", "Model number")}{text("series", "Product series")}{text("country", "Country of origin")}
          {select("condition", "Condition", [["NEW", "New"], ["REFURBISHED", "Refurbished"]])}
        </div>
        {textarea("shortDescription", "Short description", 600)}
        <RichDescription value={getValues("description")} changed={description => setValue("description", description, { shouldDirty: true })} />
      </>}
      {section === 1 && <>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {text("mrp", "MRP ₹", { decimal: true })}{text("sellingPrice", "Selling price ₹", { decimal: true })}
          {text("offerPrice", "Offer price ₹", { decimal: true })}{text("offerStart", "Offer starts", { type: "datetime-local" })}
          {text("offerEnd", "Offer ends", { type: "datetime-local" })}{text("gstRate", "GST percentage", { decimal: true })}{text("hsn", "HSN code", { max: 8 })}
        </div>
        <p className="text-xs text-muted-foreground">Offer timestamps use your browser’s local time zone.</p>
        <div className="flex flex-wrap gap-4">{checkbox("offerEnabled", "Offer enabled")}{checkbox("priceIncludesGst", "Price includes GST")}{checkbox("rfqOnly", "Request for Quote only")}</div>
        <PricePreview controlValues={getValues()} control={control} />
      </>}
      {section === 2 && <>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {integer("quantity", "Stock quantity")}{integer("lowStock", "Low-stock threshold")}{integer("minOrder", "Minimum order quantity", 1)}
          {integer("maxOrder", "Maximum order quantity", 1)}{integer("increment", "Order increment", 1)}
          {select("unit", "Unit of measurement", units.map(value => [value, value.toLowerCase()]))}
          {text("dispatch", "Estimated dispatch time")}{!current[4] && select("availability", "Availability", stock.map(value => [value, stockLabels[value]]))}
        </div>
        <div className="flex flex-wrap gap-4">{checkbox("trackStock", "Track stock")}{checkbox("allowBackorder", "Allow backorder")}</div>
        {current[4] && item && <p className="text-sm">Saved availability <Availability status={item.stockStatus} /></p>}
      </>}
      {(section === 3 || section === 5) && (item ? <ProductMedia key={section} product={item} options={options} images={section === 3} updated={reload} />
        : <p className="text-sm text-muted-foreground">Save the product as a draft to attach files.</p>)}
      {section === 4 && <div className="space-y-4">
        {templates.isError && <p role="alert" className="text-sm text-destructive">Could not load the subcategory template.</p>}
        {templates.data?.[0] && <p className="text-sm text-muted-foreground">Template · {templates.data[0].name}</p>}
        {fields.filter(field => !specs.some(spec => matches(spec, field))).map(field => <label key={field.group + "/" + field.name + "/" + field.unit}
          className="grid gap-1 text-sm font-medium">{field.group} · {field.name} {field.unit}
          {["OPTION", "BOOLEAN"].includes(field.type) ? <select className={inputStyle} value="" onChange={e => { if (e.target.value) loadField(field, e.target.value); }}>
            <option value="">Choose a value</option>{(field.type === "BOOLEAN" ? ["true", "false"] : field.options).map(option => <option key={option}>{option}</option>)}
          </select> : <Button variant="secondary" onClick={() => loadField(field, "")}>Add {field.name}</Button>}
        </label>)}
        {specs.map((spec, index) => {
          const template = fields.find(field => matches(spec, field));
          return <fieldset className="grid gap-2 rounded border border-border p-3 sm:grid-cols-2 xl:grid-cols-4" key={index}>
            <legend className="text-sm font-semibold">Specification</legend>
            {(["group", "name", "unit"] as const).map(key => <label key={key} className="grid gap-1 text-xs capitalize">{key}
              <input className={inputStyle} value={spec[key] ?? ""} readOnly={Boolean(template)} onChange={event => editSpec(index, { [key]: event.target.value })} />
            </label>)}
            <label className="grid gap-1 text-xs">Type<select className={inputStyle} disabled={Boolean(template)} value={spec.type}
              onChange={event => editSpec(index, { type: event.target.value as Spec["type"] })}>
              {types.filter(type => type !== "OPTION" || spec.type === "OPTION").map(type => <option key={type}>{type}</option>)}
            </select></label>
            <label className="grid gap-1 text-xs">Value{spec.type === "BOOLEAN" || (spec.type === "OPTION" && template)
              ? <select className={inputStyle} value={spec.value} onChange={event => editSpec(index, { value: event.target.value })}>
                <option value="">Select</option>{(spec.type === "BOOLEAN" ? ["true", "false"] : template!.options).map(value => <option key={value}>{value}</option>)}
              </select> : <input className={inputStyle} inputMode={spec.type === "NUMBER" ? "decimal" : undefined} value={spec.value}
                onChange={event => editSpec(index, { value: event.target.value })} />}
            </label>
            <label className="grid gap-1 text-xs">Order<input type="number" min={0} className={inputStyle} value={spec.position}
              onChange={event => editSpec(index, { position: Number(event.target.value) })} /></label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={spec.filterable} onChange={event => editSpec(index, { filterable: event.target.checked })} />Filterable</label>
            <Button variant="secondary" onClick={() => { setSpecs(items => items.filter((_, at) => at !== index)); setSpecDirty(true); }}>Remove</Button>
          </fieldset>;
        })}
        <Button variant="secondary" onClick={() => { setSpecs(items => [...items, { group: "General", name: "", type: "TEXT", value: "", unit: null, filterable: false, position: items.length }]); setSpecDirty(true); }}>Add custom specification</Button>
      </div>}
      {section === 6 && <>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {text("weight", "Product weight")}{text("packageWeight", "Package weight")}{select("weightUnit", "Weight unit", [["", "Select"], ["kg", "kg"], ["g", "g"]])}
          {text("length", "Length")}{text("width", "Width")}{text("height", "Height")}{select("dimensionUnit", "Dimension unit", [["", "Select"], ["mm", "mm"], ["cm", "cm"], ["m", "m"]])}
          {text("warrantyDuration", "Warranty duration")}{text("warrantyType", "Warranty type")}
        </div>
        {textarea("warrantyDescription", "Warranty description", 3000)}{textarea("packageContents", "Package contents", 3000)}
        {checkbox("returnEligible", "Return eligible")}{textarea("returnPolicy", "Return policy information", 3000)}
      </>}
      {section === 7 && <>
        <div className="grid gap-3 sm:grid-cols-2">{select("status", "Publication status", statuses.map(value => [value, value.toLowerCase()]))}
          {integer("displayOrder", "Display order")}{text("metaTitle", "SEO meta title", { max: 70 })}{text("metaDescription", "SEO meta description", { max: 160 })}</div>
        {textarea("keywords", "Search keywords", 500)}
        <div className="flex flex-wrap gap-4">{checkbox("active", "Active")}{checkbox("featured", "Featured product")}
          {checkbox("newArrival", "New arrival")}{checkbox("bestSeller", "Curated best seller")}</div>
      </>}
      {errors.root && <p role="alert" className="rounded-md border border-border p-3 text-sm text-destructive">{errors.root.message}</p>}
      {notice && <div role="status" className="fixed bottom-4 right-4 z-30 rounded-md bg-primary p-3 text-sm text-primary-foreground shadow-lg">{notice}</div>}
      <div className="flex flex-wrap gap-2 border-t border-border pt-4">
        <Button variant="secondary" disabled={saving} onClick={() => void save("DRAFT")}>Save Draft</Button>
        <Button disabled={saving} onClick={() => void save("PUBLISHED")}>Publish Product</Button>
        {item && <Button variant="secondary" disabled={saving} onClick={() => void save(current[0] as ProductStatus)}>Save Changes</Button>}
      </div>
    </div>
    {preview && <Modal title="Product preview" close={() => setPreview(false)}>
      <div className="space-y-3"><ProductImage url={item?.images[0]?.url} alt={item?.images[0]?.alt} className="aspect-[4/3] w-full" />
        <h3 className="font-bold">{current[1] || "Untitled product"}</h3><p className="text-sm">MPN {current[2] || "—"}</p>
        {item && <><ProductPrice product={{ price: item.price, rfqOnly: current[3] }} expanded /><Availability status={item.stockStatus} /></>}
        <p className="text-sm text-muted-foreground">Prices and stock reflect saved values.</p>
        <Button variant="secondary" onClick={() => setPreview(false)}>Close preview</Button>
      </div>
    </Modal>}
  </div>;
}

const priceResult = z.object({
  effective: z.string(), final: z.string(), mrp: z.string().nullable(), savings: z.string(), discount: z.number(),
  gst: z.string(), gstRate: z.string(), onOffer: z.boolean(), priceIncludesGst: z.boolean(),
}).nullable();
function PricePreview({ control, controlValues }: { control: import("react-hook-form").Control<Form>; controlValues: Form }) {
  const watched = useWatch({ control, name: ["mrp", "sellingPrice", "offerPrice", "offerEnabled", "offerStart", "offerEnd", "priceIncludesGst", "gstRate", "rfqOnly"] });
  const [mrp, sellingPrice, offerPrice, offerEnabled, offerStart, offerEnd, priceIncludesGst, gstRate, rfqOnly] = watched;
  const [preview, setPreview] = useState<z.infer<typeof priceResult>>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      let active = true;
      setBusy(true);
      const input = { mrp: mrp || null, sellingPrice: sellingPrice || null, offerPrice: offerPrice || null, offerEnabled,
        offerStart: offerStart ? new Date(offerStart).toISOString() : null, offerEnd: offerEnd ? new Date(offerEnd).toISOString() : null,
        priceIncludesGst, gstRate: gstRate || "0", rfqOnly };
      void withAccess(() => mutateApiData("/admin/products/price-preview", "POST", input, priceResult)).then(({ data }) => {
        if (active) { setPreview(data); setError(""); }
      }).catch((error: unknown) => { if (active) { setPreview(undefined); setError(error instanceof Error ? error.message : "Price preview unavailable."); } })
        .finally(() => { if (active) setBusy(false); });
      function cancel() { active = false; }
      cancellation = cancel;
    }, 550);
    let cancellation: (() => void) | undefined;
    return () => { clearTimeout(timer); cancellation?.(); };
  }, [mrp, sellingPrice, offerPrice, offerEnabled, offerStart, offerEnd, priceIncludesGst, gstRate, rfqOnly]);
  return <div className="rounded-md border border-border p-3">
    <p className="mb-1 text-sm font-semibold">Customer price preview</p>
    {busy ? <p role="status" className="text-sm">Calculating…</p> : error
      ? <p role="alert" className="text-sm text-destructive">{error}</p>
      : <ProductPrice expanded product={{ rfqOnly: rfqOnly ?? controlValues.rfqOnly, price: preview ?? null }} />}
    {!busy && preview && <p className="text-xs text-muted-foreground">Effective entered price ₹{preview.effective} · GST ₹{preview.gst} · Final ₹{preview.final}</p>}
  </div>;
}
