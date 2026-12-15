"use client";

import Link from "next/link";
import { useDeferredValue, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState } from "@/components/page-state";
import { getApiData } from "@/services/api";
import { AdminEditor, Modal, useParents } from "./admin-editor";
import { mutateApiData, withAccess } from "./catalog-client";
import { CategoryArtwork, Pagination } from "./public-categories";
import { adminCatalogKey, adminItemSchema, inputStyle, listing, publicCategoriesKey, type Kind, type TaxonomyItem } from "./taxonomy";

export function AdminBreadcrumb({ current, parent }: { current: string; parent?: string }) {
  return <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
    <Link href="/admin/dashboard" className="underline">Dashboard</Link> /
    {parent && <><Link href="/admin/categories" className="mx-1 underline">{parent}</Link> /</>} {current}
  </nav>;
}

export function AdminTaxonomy({ kind, parentId }: { kind: Kind; parentId?: string }) {
  const main = kind === "categories";
  const title = main ? "Categories" : "Subcategories";
  const label = main ? "category" : "subcategory";
  const [search, setSearch] = useState("");
  const deferred = useDeferredValue(search);
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState("order");
  const [selectedParent, setSelectedParent] = useState("");
  const [page, setPage] = useState(1);
  const [editor, setEditor] = useState<TaxonomyItem | "create" | null>(null);
  const [confirmation, setConfirmation] = useState<TaxonomyItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const queryClient = useQueryClient();
  const parents = useParents(!main && !parentId);
  const query = new URLSearchParams({ page: String(page), search: deferred.trim(), sort });
  if (status) query.set("status", status);
  if (parentId || selectedParent) query.set("categoryId", parentId || selectedParent);
  const results = useQuery({
    queryKey: [...adminCatalogKey, kind, query.toString()],
    queryFn: async () => (await withAccess(() => getApiData("/admin/" + kind + "?" + query, listing(adminItemSchema)))).data,
    retry: false,
  });

  function updated(message: string) {
    setNotice(message);
    setError("");
    void queryClient.invalidateQueries({ queryKey: adminCatalogKey });
    void queryClient.invalidateQueries({ queryKey: publicCategoriesKey });
  }

  async function change(item: TaxonomyItem, remove: boolean) {
    setBusy(true);
    setError("");
    try {
      const path = "/admin/" + kind + "/" + item.id;
      if (remove) await withAccess(() => mutateApiData(path, "DELETE", undefined, z.object({ deleted: z.literal(true) })));
      else await withAccess(() => mutateApiData(path + "/status", "PATCH", { active: !item.active }, adminItemSchema));
      setConfirmation(null);
      if (remove && results.data?.items.length === 1 && page > 1) setPage(page - 1);
      updated(remove ? "Record deleted." : "Status updated.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The operation failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-5">
      {!parentId && <AdminBreadcrumb current={title} />}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{title}</h1>
        <Button onClick={() => { setError(""); setEditor("create"); }}><Plus size={17} aria-hidden="true" />Create {label}</Button>
      </div>
      {notice && <div role="status" className="flex justify-between rounded-md bg-accent px-4 py-2 text-sm text-accent-foreground">{notice}
        <button type="button" onClick={() => setNotice("")} aria-label="Dismiss notification">×</button>
      </div>}
      {error && !confirmation && <p role="alert" className="rounded-md border border-border bg-background p-3 text-sm text-destructive">{error}</p>}
      <div className="grid gap-3 rounded-xl border border-border bg-background p-4 sm:grid-cols-2 xl:grid-cols-4">
        <label className="grid gap-1 text-sm">Search<input className={inputStyle} value={search} maxLength={120}
          onChange={event => { setSearch(event.target.value); setPage(1); }} placeholder="Name or slug" /></label>
        <label className="grid gap-1 text-sm">Status<select className={inputStyle} value={status} onChange={event => { setStatus(event.target.value); setPage(1); }}>
          <option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option>
        </select></label>
        <label className="grid gap-1 text-sm">Sort by<select className={inputStyle} value={sort} onChange={event => { setSort(event.target.value); setPage(1); }}>
          <option value="order">Display order</option><option value="name">Name</option><option value="newest">Newest</option>
        </select></label>
        {!main && !parentId && <label className="grid gap-1 text-sm">Parent category<select className={inputStyle} value={selectedParent}
          onChange={event => { setSelectedParent(event.target.value); setPage(1); }}>
          <option value="">All categories</option>{parents.data?.map(parent => <option key={parent.id} value={parent.id}>{parent.name}</option>)}
        </select></label>}
      </div>
      {results.isPending && <div className="h-56 animate-pulse rounded-xl border border-border bg-background" role="status" aria-label="Loading catalogue" />}
      {results.isError && <ErrorState retry={() => void results.refetch()} />}
      {results.data?.items.length === 0 && <EmptyState title={`No ${kind} found`} description="Create a record or change the current filters." />}
      {results.data && results.data.items.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-border bg-background" tabIndex={0} aria-label={title + " table"}>
          <table className="min-w-full text-left text-sm">
            <thead className="bg-muted">
              <tr>{["#", ...(main ? ["Image"] : []), "Name", ...(!main ? ["Parent category"] : []), "Slug",
                main ? "Subcategories" : "Products", "Display order", "Status", "Created date", "Actions"].map(column =>
                <th scope="col" key={column} className="whitespace-nowrap p-3">{column}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-border">
              {results.data.items.map((item, index) => (
                <tr key={item.id}>
                  <td className="p-3">{(page - 1) * results.data.limit + index + 1}</td>
                  {main && <td className="p-3"><CategoryArtwork url={item.imageUrl} /></td>}
                  <th scope="row" className="min-w-36 p-3 font-semibold">{main
                    ? <Link className="text-primary underline underline-offset-4" href={`/admin/categories/${item.id}`}>{item.name}</Link> : item.name}</th>
                  {!main && <td className="p-3">{item.category?.name}</td>}
                  <td className="p-3">{item.slug}</td>
                  <td className="p-3">{main ? item._count?.subcategories : item.productCount}</td>
                  <td className="p-3">{item.displayOrder}</td>
                  <td className="p-3"><span className={item.active ? "rounded-full bg-accent px-2 py-1 text-accent-foreground" : "rounded-full bg-muted px-2 py-1 text-muted-foreground"}>{item.active ? "Active" : "Inactive"}</span></td>
                  <td className="whitespace-nowrap p-3">{new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(new Date(item.createdAt))}</td>
                  <td className="p-3"><div className="flex flex-wrap gap-1">
                    <Button variant="secondary" onClick={() => setEditor(item)}>Edit</Button>
                    <Button variant="secondary" disabled={busy} onClick={() => void change(item, false)}>{item.active ? "Deactivate" : "Activate"}</Button>
                    <Button variant="secondary" disabled={busy} className="text-destructive" onClick={() => { setError(""); setConfirmation(item); }}>Delete</Button>
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {results.data && <Pagination page={page} pages={Math.max(1, Math.ceil(results.data.total / results.data.limit))} change={setPage} />}
      {editor && <AdminEditor kind={kind} item={editor === "create" ? undefined : editor} parentId={parentId}
        close={() => setEditor(null)} done={message => { setEditor(null); updated(message); }} />}
      {confirmation && <Modal title={`Delete ${label}?`} close={() => { if (!busy) setConfirmation(null); }}>
        <p>Delete <strong>{confirmation.name}</strong> permanently?</p>
        {main && <p className="mt-2 text-sm text-muted-foreground">A category with subcategories cannot be deleted.</p>}
        {error && <p className="mt-3 text-sm text-destructive" role="alert">{error}</p>}
        <div className="mt-5 flex justify-end gap-3">
          <Button variant="secondary" disabled={busy} onClick={() => setConfirmation(null)}>Cancel</Button>
          <Button className="bg-destructive text-white" disabled={busy} onClick={() => void change(confirmation, true)}>{busy ? "Deleting…" : "Delete permanently"}</Button>
        </div>
      </Modal>}
    </section>
  );
}

export function AdminCategoryDetails({ id }: { id: string }) {
  const result = useQuery({
    queryKey: [...adminCatalogKey, "category", id],
    queryFn: async () => (await withAccess(() => getApiData("/admin/categories/" + id, adminItemSchema))).data,
    retry: false,
  });
  if (result.isError) return <ErrorState retry={() => void result.refetch()} />;
  if (!result.data) return <div role="status" aria-label="Loading category" className="h-44 animate-pulse rounded-xl bg-background" />;
  const category = result.data;
  return (
    <div className="space-y-6">
      <AdminBreadcrumb current={category.name} parent="Categories" />
      <div className="flex items-start gap-4 rounded-xl border border-border bg-background p-5">
        <CategoryArtwork url={category.imageUrl} />
        <div><h1 className="text-2xl font-bold">{category.name}</h1>
          <p className="mt-2 text-sm text-muted-foreground">{category.shortDescription}</p>
          <p className="mt-2 text-sm">{category._count?.subcategories ?? 0} subcategories</p>
        </div>
      </div>
      <AdminTaxonomy kind="subcategories" parentId={id} />
    </div>
  );
}
