"use client";

import { useDeferredValue, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState } from "@/components/page-state";
import { Modal } from "@/features/catalog/admin-editor";
import { AdminBreadcrumb } from "@/features/catalog/admin-taxonomy";
import { withAccess } from "@/features/catalog/catalog-client";
import { Pagination } from "@/features/catalog/public-categories";
import { inputStyle } from "@/features/catalog/taxonomy";
import { getApiData, mutateApiData } from "@/services/api";
import { BrandArtwork } from "./artwork";
import { BrandEditor } from "./admin-editor";
import { brandListSchema, brandSchema, brandsKey, summarySchema, type Brand } from "./model";

export function AdminBrands() {
  const [search, setSearch] = useState("");
  const deferred = useDeferredValue(search);
  const [status, setStatus] = useState("");
  const [featured, setFeatured] = useState("");
  const [sort, setSort] = useState("order");
  const [page, setPage] = useState(1);
  const [editor, setEditor] = useState<Brand | "create" | null>(null);
  const [detail, setDetail] = useState<string>();
  const [deleting, setDeleting] = useState<Brand>();
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState("");
  const [error, setError] = useState("");
  const client = useQueryClient();
  const params = new URLSearchParams({ search: deferred.trim(), sort, page: String(page) });
  if (status) params.set("status", status);
  if (featured) params.set("featured", featured);
  const summary = useQuery({
    queryKey: [...brandsKey, "admin", "summary"],
    queryFn: async () => (await withAccess(() => getApiData("/admin/brands/summary", summarySchema))).data, retry: false,
  });
  const results = useQuery({
    queryKey: [...brandsKey, "admin", params.toString()],
    queryFn: async () => (await withAccess(() => getApiData("/admin/brands?" + params, brandListSchema))).data, retry: false,
  });
  const selected = useQuery({
    queryKey: [...brandsKey, "admin", "detail", detail], enabled: Boolean(detail),
    queryFn: async () => (await withAccess(() => getApiData("/admin/brands/" + detail, brandSchema))).data, retry: false,
  });

  function reload() {
    void client.invalidateQueries({ queryKey: brandsKey });
  }

  async function change(brand: Brand, remove = false) {
    setBusy(true); setError("");
    const path = "/admin/brands/" + brand.id;
    try {
      if (remove) {
        await withAccess(() => mutateApiData(path, "DELETE", undefined, z.object({ deleted: z.literal(true) })));
        if (results.data?.items.length === 1 && page > 1) setPage(page - 1);
        setDeleting(undefined);
      } else await withAccess(() => mutateApiData(path + "/status", "PATCH", { active: !brand.active }, brandSchema));
      reload();
      setToast(remove ? "Brand deleted." : "Brand status updated.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The operation failed.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="space-y-5">
    <AdminBreadcrumb current="Brands" />
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-bold">Brands</h1>
      <Button onClick={() => setEditor("create")}><Plus size={17} aria-hidden="true" />Create brand</Button>
    </div>
    {summary.isError && <p role="alert" className="text-sm text-destructive">Brand totals could not be loaded.</p>}
    <dl className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      {([[ "Total brands", "total"], ["Active brands", "active"], ["Inactive brands", "inactive"], ["Featured brands", "featured"]] as const)
        .map(([label, key]) => <div key={key} className="rounded-xl border border-border bg-background p-4">
          <dt className="text-sm text-muted-foreground">{label}</dt><dd className="mt-2 text-2xl font-bold">{summary.data?.[key] ?? "—"}</dd>
        </div>)}
    </dl>
    {toast && <div role="status" className="fixed right-4 bottom-4 z-30 flex max-w-[92vw] gap-4 rounded-md bg-primary px-4 py-3 text-sm text-primary-foreground shadow-lg">
      <span>{toast}</span><button type="button" aria-label="Dismiss notification" onClick={() => setToast("")}>×</button>
    </div>}
    {error && !deleting && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <div className="grid gap-3 rounded-xl border border-border bg-background p-4 sm:grid-cols-2 xl:grid-cols-4">
      <label className="grid gap-1 text-sm">Search brands<input className={inputStyle} value={search} maxLength={120}
        onChange={event => { setSearch(event.target.value); setPage(1); }} /></label>
      <label className="grid gap-1 text-sm">Status<select className={inputStyle} value={status} onChange={event => { setStatus(event.target.value); setPage(1); }}>
        <option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option>
      </select></label>
      <label className="grid gap-1 text-sm">Featured<select className={inputStyle} value={featured} onChange={event => { setFeatured(event.target.value); setPage(1); }}>
        <option value="">All brands</option><option value="true">Featured</option><option value="false">Not featured</option>
      </select></label>
      <label className="grid gap-1 text-sm">Sort by<select className={inputStyle} value={sort} onChange={event => { setSort(event.target.value); setPage(1); }}>
        <option value="order">Display order</option><option value="name">Name, A to Z</option><option value="name-desc">Name, Z to A</option><option value="newest">Newest</option>
      </select></label>
    </div>
    {results.isPending && <div role="status" aria-label="Loading brands" className="h-52 animate-pulse rounded-xl border border-border bg-background" />}
    {results.isError && <ErrorState retry={() => void results.refetch()} />}
    {results.data?.items.length === 0 && <EmptyState title="No brands found" description="Create a brand or change the filters." />}
    {results.data && results.data.items.length > 0 && <div className="overflow-x-auto rounded-xl border border-border bg-background" tabIndex={0} aria-label="Brands table">
      <table className="min-w-full text-left text-sm">
        <thead className="bg-muted"><tr>{["#", "Logo", "Brand", "Slug", "Country of origin", "Products", "Featured", "Order", "Status", "Created", "Actions"]
          .map(label => <th scope="col" className="whitespace-nowrap p-3" key={label}>{label}</th>)}</tr></thead>
        <tbody className="divide-y divide-border">{results.data.items.map((brand, index) => <tr key={brand.id}>
          <td className="p-3">{(page - 1) * results.data.limit + index + 1}</td>
          <td className="p-3"><BrandArtwork url={brand.logoUrl} /></td>
          <th scope="row" className="min-w-36 p-3"><button type="button" className="text-left text-primary underline" onClick={() => setDetail(brand.id)}>{brand.name}</button></th>
          <td className="p-3">{brand.slug}</td><td className="p-3">{brand.country || "—"}</td>
          <td className="p-3">{brand.productCount}</td><td className="p-3">{brand.featured ? "Yes" : "No"}</td><td className="p-3">{brand.displayOrder}</td>
          <td className="p-3"><span className={brand.active ? "rounded-full bg-accent px-2 py-1 text-accent-foreground" : "rounded-full bg-muted px-2 py-1"}>{brand.active ? "Active" : "Inactive"}</span></td>
          <td className="whitespace-nowrap p-3">{new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(new Date(brand.createdAt))}</td>
          <td className="p-3"><div className="flex flex-wrap gap-1">
            <Button variant="secondary" onClick={() => setEditor(brand)}>Edit</Button>
            <Button variant="secondary" disabled={busy} onClick={() => void change(brand)}>{brand.active ? "Deactivate" : "Activate"}</Button>
            <Button variant="secondary" disabled={busy} className="text-destructive" onClick={() => { setError(""); setDeleting(brand); }}>Delete</Button>
          </div></td>
        </tr>)}</tbody>
      </table>
    </div>}
    {results.data && <Pagination page={page} pages={Math.max(1, Math.ceil(results.data.total / results.data.limit))} change={setPage} />}
    {editor && <BrandEditor key={editor === "create" ? "create" : editor.id} item={editor === "create" ? undefined : editor} images={Boolean(summary.data?.images)}
      close={() => setEditor(null)} imageChanged={reload} done={brand => {
        reload();
        if (editor === "create" && summary.data?.images) setEditor(brand);
        else setEditor(null);
        setToast(editor === "create" ? "Brand created." : "Brand changes saved.");
      }} />}
    {detail && <Modal title={selected.data?.name ?? "Brand details"} close={() => setDetail(undefined)}>
      {selected.isPending && <p role="status">Loading brand…</p>}
      {selected.isError && <ErrorState retry={() => void selected.refetch()} />}
      {selected.data && <div className="space-y-4">
        {selected.data.bannerUrl && <BrandArtwork url={selected.data.bannerUrl} banner />}
        <BrandArtwork url={selected.data.logoUrl} />
        <p className="whitespace-pre-line text-sm">{selected.data.description || selected.data.shortDescription}</p>
        <dl className="grid grid-cols-2 gap-2 text-sm">
          <dt>Slug</dt><dd>{selected.data.slug}</dd><dt>Country of origin</dt><dd>{selected.data.country || "—"}</dd>
          <dt>Official website</dt><dd className="break-all">{selected.data.websiteUrl || "—"}</dd>
          <dt>SEO meta title</dt><dd>{selected.data.metaTitle || "—"}</dd><dt>SEO meta description</dt><dd>{selected.data.metaDescription || "—"}</dd>
        </dl>
        <Button onClick={() => { setEditor(selected.data); setDetail(undefined); }}>Edit brand</Button>
      </div>}
    </Modal>}
    {deleting && <Modal title="Delete brand?" close={() => { if (!busy) setDeleting(undefined); }}>
      <p>Delete <strong>{deleting.name}</strong> permanently?</p>
      {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="secondary" disabled={busy} onClick={() => setDeleting(undefined)}>Cancel</Button>
        <Button className="bg-destructive text-white" disabled={busy} onClick={() => void change(deleting, true)}>Delete permanently</Button>
      </div>
    </Modal>}
  </section>;
}
