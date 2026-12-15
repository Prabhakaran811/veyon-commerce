"use client";

import Link from "next/link";
import { useDeferredValue, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState } from "@/components/page-state";
import { Modal } from "@/features/catalog/admin-editor";
import { AdminBreadcrumb } from "@/features/catalog/admin-taxonomy";
import { withAccess } from "@/features/catalog/catalog-client";
import { Pagination } from "@/features/catalog/public-categories";
import { adminCatalogKey, inputStyle, publicCategoriesKey } from "@/features/catalog/taxonomy";
import { brandsKey } from "@/features/brands/model";
import { getApiData, mutateApiData } from "@/services/api";
import { Availability, ProductImage, ProductPrice } from "./card";
import { useProductOptions } from "./admin-editor";
import { adminPage, adminProductSchema, productKey, rupees, sorts, statuses, stock, stockLabels, type AdminProduct } from "./model";

const summarySchema = z.object({
  total: z.number(), published: z.number(), draft: z.number(), offers: z.number(), inStock: z.number(), lowStock: z.number(), outOfStock: z.number(),
});
const cards = [
  ["Total products", "total"], ["Published products", "published"], ["Draft products", "draft"], ["Active offers", "offers"],
  ["In-stock products", "inStock"], ["Low-stock products", "lowStock"], ["Out-of-stock products", "outOfStock"],
] as const;
const tone = "rounded-md bg-muted px-2 py-1 text-xs font-semibold";

export function AdminProducts() {
  const client = useQueryClient();
  const options = useProductOptions();
  const [filters, setFilters] = useState<Record<string, string>>({ sort: "newest" });
  const [search, setSearch] = useState("");
  const deferred = useDeferredValue(search);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string[]>([]);
  const [view, setView] = useState<AdminProduct>();
  const [deleting, setDeleting] = useState<AdminProduct>();
  const [stockEdit, setStockEdit] = useState<AdminProduct>();
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState("");
  const [error, setError] = useState("");

  const query = new URLSearchParams({ page: String(page), search: deferred.trim() });
  Object.entries(filters).forEach(([name, value]) => { if (value) query.set(name, value); });
  const list = useQuery({
    queryKey: [...productKey, "admin", query.toString()],
    queryFn: async () => (await withAccess(() => getApiData("/admin/products?" + query, adminPage))).data, retry: false,
  });
  const summary = useQuery({
    queryKey: [...productKey, "admin", "summary"],
    queryFn: async () => (await withAccess(() => getApiData("/admin/products/summary", summarySchema))).data,
    retry: false, refetchInterval: 15000,
  });

  const availableCategories = options.data?.categories ?? [];
  const subcategories = availableCategories.find(category => category.slug === filters.category)?.subcategories ?? availableCategories.flatMap(category => category.subcategories);
  const set = (name: string, value: string) => {
    setFilters(prev => ({ ...prev, [name]: value, ...(name === "category" ? { subcategory: "" } : {}) }));
    setPage(1); setSelected([]);
  };
  const select = (name: string, label: string, choices: readonly (readonly [string, string])[], blank = "All") => (
    <label className="grid gap-1 text-sm">{label}
      <select value={filters[name] ?? ""} onChange={event => set(name, event.target.value)} className={inputStyle}>
        <option value="">{blank}</option>{choices.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </label>
  );

  async function execute(operation: () => Promise<unknown>, success: string, done?: () => void) {
    setBusy(true); setError(""); setToast("");
    try {
      await operation(); done?.(); setToast(success);
      for (const queryKey of [productKey, publicCategoriesKey, brandsKey, adminCatalogKey]) void client.invalidateQueries({ queryKey });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The operation failed."); }
    finally { setBusy(false); }
  }
  const update = (id: string, change: object, path = "status") =>
    withAccess(() => mutateApiData("/admin/products/" + id + "/" + path, "PATCH", change, adminProductSchema));

  function bulk(change: object) {
    if (!selected.length) return;
    void execute(() => withAccess(() => mutateApiData("/admin/products/bulk-status", "PATCH", { ids: selected, change }, z.object({ updated: z.number() }))),
      "Selected products updated.", () => setSelected([]));
  }
  function saveStock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!stockEdit) return;
    const data = new FormData(event.currentTarget);
    void execute(() => update(stockEdit.id, { quantity: Number(data.get("quantity")), lowStock: Number(data.get("lowStock")) }, "stock"),
      "Stock saved.", () => setStockEdit(undefined));
  }

  return <div className="space-y-5">
    <AdminBreadcrumb current="Products" />
    <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold">Products</h1>
      <Button asChild><Link href="/admin/products/new"><Plus size={16} />Add product</Link></Button></div>
    <dl className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
      {cards.map(([label, key]) => <div key={key} className="rounded-xl border border-border bg-background p-3">
        <dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 text-2xl font-bold">{summary.data?.[key] ?? "—"}</dd>
      </div>)}
    </dl>
    {summary.isError && <p role="alert" className="text-sm text-destructive">Product totals could not be loaded.</p>}
    <div className="grid gap-3 rounded-xl border border-border bg-background p-4 sm:grid-cols-2 xl:grid-cols-4">
      <label className="grid gap-1 text-sm">Search products<input className={inputStyle} value={search} maxLength={160} placeholder="Name, SKU, MPN, model or brand"
        onChange={event => { setSearch(event.target.value); setPage(1); setSelected([]); }} /></label>
      {select("category", "Category", availableCategories.map(item => [item.slug, item.name]))}
      {select("subcategory", "Subcategory", subcategories.map(item => [item.slug, item.name]))}
      {select("brand", "Brand", options.data?.brands.map(item => [item.slug, item.name]) ?? [])}
      {select("status", "Publication status", statuses.map(value => [value, value.toLowerCase()]))}
      {select("availability", "Availability", stock.map(value => [value, stockLabels[value]]))}
      {select("featured", "Featured", [["true", "Featured"], ["false", "Not featured"]])}
      {select("onOffer", "Active offer", [["true", "On offer"], ["false", "Regular price"]])}
      {select("sort", "Sort by", sorts, "Default order")}
      <form className="grid grid-cols-[1fr_1fr_auto] items-end gap-2 sm:col-span-2" onSubmit={event => {
        event.preventDefault(); const data = new FormData(event.currentTarget);
        setFilters(prev => ({ ...prev, minPrice: String(data.get("minPrice") ?? ""), maxPrice: String(data.get("maxPrice") ?? "") }));
        setSelected([]); setPage(1);
      }}>
        <label className="grid gap-1 text-sm">Min price ₹<input name="minPrice" inputMode="decimal" pattern="[0-9]+(\.[0-9]{1,2})?" className={inputStyle} /></label>
        <label className="grid gap-1 text-sm">Max price ₹<input name="maxPrice" inputMode="decimal" pattern="[0-9]+(\.[0-9]{1,2})?" className={inputStyle} /></label>
        <Button variant="secondary" type="submit">Apply</Button>
      </form>
    </div>
    {selected.length > 0 && <div className="flex flex-wrap items-center gap-2 rounded-md bg-accent p-3 text-sm">
      <strong>{selected.length} selected</strong>
      <Button variant="secondary" disabled={busy} onClick={() => bulk({ status: "PUBLISHED" })}>Publish selected</Button>
      <Button variant="secondary" disabled={busy} onClick={() => bulk({ status: "DRAFT" })}>Unpublish selected</Button>
      <Button variant="secondary" disabled={busy} onClick={() => bulk({ active: false })}>Deactivate selected</Button>
      <Button variant="secondary" disabled={busy} onClick={() => bulk({ active: true })}>Activate selected</Button>
      <Button variant="secondary" disabled={busy} onClick={() => { if (window.confirm("Archive selected products?")) bulk({ status: "ARCHIVED" }); }}>Archive selected</Button>
    </div>}
    {toast && <div role="status" className="fixed bottom-4 right-4 z-30 rounded-md bg-primary p-3 text-sm text-primary-foreground shadow-lg">{toast}
      <button type="button" className="ml-3" aria-label="Dismiss notification" onClick={() => setToast("")}>×</button></div>}
    {error && !deleting && !stockEdit && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {list.isPending && <div role="status" aria-label="Loading products" className="h-56 animate-pulse rounded-xl bg-background" />}
    {list.isError && <ErrorState retry={() => void list.refetch()} />}
    {list.data?.items.length === 0 && <EmptyState title="No products found" description="Add a product or update your filters." />}
    {list.data && list.data.items.length > 0 && <div className="overflow-x-auto rounded-xl border border-border bg-background" tabIndex={0} aria-label="Product table">
      <table className="min-w-full text-left text-sm">
        <thead className="bg-muted"><tr><th className="p-3"><input aria-label="Select all on this page" type="checkbox"
          checked={list.data.items.every(item => selected.includes(item.id))} onChange={event => setSelected(event.target.checked ? list.data.items.map(item => item.id) : [])} /></th>
          {["Image", "Product", "SKU", "MPN", "Brand", "Category", "Subcategory", "MRP", "Selling price", "Active offer", "Stock", "Availability", "Status", "Created", "Actions"]
            .map(label => <th scope="col" key={label} className="whitespace-nowrap p-3">{label}</th>)}</tr></thead>
        <tbody className="divide-y divide-border">{list.data.items.map(item => <tr key={item.id}>
          <td className="p-3"><input type="checkbox" aria-label={"Select " + item.name} checked={selected.includes(item.id)}
            onChange={event => setSelected(prev => event.target.checked ? [...prev, item.id] : prev.filter(id => id !== item.id))} /></td>
          <td className="p-3"><ProductImage url={item.images[0]?.url} alt="" className="size-12" /></td>
          <th className="min-w-44 p-3 font-semibold" scope="row"><button type="button" onClick={() => setView(item)} className="text-left text-primary underline">{item.name}</button>
            {item.featured && <span className="ml-1 text-xs text-primary">Featured</span>}</th>
          <td className="p-3 font-mono text-xs">{item.sku}</td><td className="p-3">{item.mpn || "—"}</td>
          <td className="p-3">{item.brand?.name ?? "—"}</td><td className="p-3">{item.subcategory?.category.name ?? "—"}</td><td className="p-3">{item.subcategory?.name ?? "—"}</td>
          <td className="p-3">{item.mrp ? rupees(item.mrp) : "—"}</td><td className="p-3">{item.sellingPrice ? rupees(item.sellingPrice) : "—"}</td>
          <td className="p-3">{item.price?.onOffer && item.offerPrice ? rupees(item.offerPrice) : "—"}</td><td className="p-3">{item.quantity}</td>
          <td className="p-3"><Availability status={item.stockStatus} /></td>
          <td className="space-y-1 p-3"><span className={tone}>{item.status.toLowerCase()}</span><p className="text-xs">{item.active ? "Active" : "Inactive"}</p></td>
          <td className="whitespace-nowrap p-3">{new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(new Date(item.createdAt))}</td>
          <td className="min-w-64 p-3"><div className="flex flex-wrap gap-1">
            <Button asChild variant="secondary"><Link href={"/admin/products/" + item.id}>Edit</Link></Button>
            <Button variant="secondary" disabled={busy} onClick={() => { setError(""); setStockEdit(item); }}>Stock</Button>
            <Button variant="secondary" disabled={busy} onClick={() => void execute(() => update(item.id, { active: !item.active }), "Visibility updated.")}>{item.active ? "Deactivate" : "Activate"}</Button>
            <Button variant="secondary" disabled={busy} onClick={() => void execute(() => update(item.id, { status: item.status === "DRAFT" ? "PUBLISHED" : "DRAFT" }), "Publication status updated.")}>
              {item.status === "DRAFT" ? "Publish" : item.status === "ARCHIVED" ? "Restore draft" : "Unpublish"}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => void execute(() => withAccess(() => mutateApiData("/admin/products/" + item.id + "/duplicate", "POST", undefined, adminProductSchema)), "Draft copy created.")}>Duplicate</Button>
            {item.status !== "ARCHIVED" && <Button variant="secondary" disabled={busy} onClick={() => { if (window.confirm("Archive this product?")) void execute(() => update(item.id, { status: "ARCHIVED" }), "Product archived."); }}>Archive</Button>}
            {item.status !== "PUBLISHED" && !item.publishedAt && <Button variant="secondary" disabled={busy} className="text-destructive" onClick={() => { setError(""); setDeleting(item); }}>Delete</Button>}
          </div></td>
        </tr>)}</tbody>
      </table>
    </div>}
    {list.data && <Pagination page={page} pages={Math.max(1, Math.ceil(list.data.total / list.data.limit))} change={value => { setPage(value); setSelected([]); }} />}
    {view && <Modal title={view.name} close={() => setView(undefined)}>
      <ProductImage url={view.images[0]?.url} alt="" className="aspect-[4/3] w-full" />
      <p className="my-2 text-sm">{view.shortDescription}</p><ProductPrice product={view} expanded />
      <p className="my-2 text-sm">SKU {view.sku} · MPN {view.mpn || "—"}</p>
      <Button asChild variant="secondary"><Link href={"/admin/products/" + view.id}>Open product editor</Link></Button>
    </Modal>}
    {stockEdit && <Modal title="Update stock" close={() => { if (!busy) setStockEdit(undefined); }}>
      <form className="space-y-3" onSubmit={saveStock}>
        <label className="grid gap-1 text-sm">Quantity<input name="quantity" type="number" min={0} required defaultValue={stockEdit.quantity} className={inputStyle} /></label>
        <label className="grid gap-1 text-sm">Low-stock threshold<input name="lowStock" type="number" min={0} required defaultValue={stockEdit.lowStock} className={inputStyle} /></label>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button type="submit" disabled={busy}>Save stock</Button>
      </form>
    </Modal>}
    {deleting && <Modal title="Delete product?" close={() => { if (!busy) setDeleting(undefined); }}>
      <p>Delete <strong>{deleting.name}</strong> permanently?</p>
      {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
      <div className="mt-4 flex gap-2"><Button variant="secondary" disabled={busy} onClick={() => setDeleting(undefined)}>Cancel</Button>
        <Button className="bg-destructive text-white" disabled={busy} onClick={() => void execute(() => withAccess(() =>
          mutateApiData("/admin/products/" + deleting.id, "DELETE", undefined, z.object({ deleted: z.literal(true) }))), "Product deleted.", () => {
          if (page > 1 && list.data?.items.length === 1) setPage(page - 1);
          setSelected(prev => prev.filter(id => id !== deleting.id)); setDeleting(undefined);
        })}>Delete permanently</Button></div>
    </Modal>}
  </div>;
}
