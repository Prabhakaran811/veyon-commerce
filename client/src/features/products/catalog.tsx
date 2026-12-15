"use client";

import { Suspense, useState, type FormEvent } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { LayoutGrid, List, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState } from "@/components/page-state";
import { Modal } from "@/features/catalog/admin-editor";
import { Pagination } from "@/features/catalog/public-categories";
import { inputStyle } from "@/features/catalog/taxonomy";
import { getApiData } from "@/services/api";
import { ProductCard } from "./card";
import { cardsPage, filtersSchema, productKey, sorts, stockLabels, type ProductFilters } from "./model";

type Scope = { category?: string; subcategory?: string; brand?: string };
type Spec = { key: string; value: string };
const queryKeys = ["search", "searchBy", "category", "subcategory", "brand", "minPrice", "maxPrice", "availability", "inStock", "onOffer", "featured", "newArrival", "specifications", "sort", "page"];
function parseSpecs(value: string | null): Spec[] {
  try {
    const result: unknown = JSON.parse(value ?? "[]");
    if (Array.isArray(result)) return result.filter(item => typeof item?.key === "string" && typeof item?.value === "string").slice(0, 24);
  } catch {}
  return [];
}

export function ProductSkeleton() {
  return <div role="status" aria-label="Loading products" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
    {[1, 2, 3].map(key => <div key={key} className="h-60 animate-pulse rounded-xl border border-border bg-background" />)}
  </div>;
}

function FilterPanel({ scope, filters, params, change, clear }: {
  scope: Scope; filters?: ProductFilters; params: URLSearchParams; change: (key: string, value: string) => void; clear: () => void;
}) {
  const selected = parseSpecs(params.get("specifications"));
  const specs = new Map<string, ProductFilters["specifications"]>();
  for (const item of filters?.specifications ?? []) specs.set(item.key, [...(specs.get(item.key) ?? []), item]);
  const filter = (key: "category" | "subcategory" | "brand" | "availability", label: string, items: ProductFilters["categories"] = []) => {
    const selectedValue = params.get(key) ?? "";
    return <label className="grid gap-1 text-sm font-medium">{label}
      <select className={inputStyle} value={selectedValue} onChange={event => change(key, event.target.value)}>
        <option value="">All</option>
        {selectedValue && !items.some(item => item.value === selectedValue) && <option value={selectedValue}>{selectedValue}</option>}
        {items.map(item => <option key={item.value} value={item.value}>
          {key === "availability" ? stockLabels[item.label as keyof typeof stockLabels] ?? item.label : item.label} ({item.count})
        </option>)}
      </select>
    </label>;
  };
  return <div className="space-y-4">
    <div className="flex items-center justify-between gap-2"><h2 className="font-semibold">Filters</h2>
      <button type="button" className="text-sm text-primary underline" onClick={clear}>Clear all</button>
    </div>
    {!scope.category && filter("category", "Category", filters?.categories)}
    {!scope.subcategory && filter("subcategory", "Subcategory", filters?.subcategories)}
    {!scope.brand && filter("brand", "Brand", filters?.brands)}
    {filter("availability", "Availability", filters?.availability)}
    <form className="space-y-2" key={(params.get("minPrice") ?? "") + "/" + (params.get("maxPrice") ?? "")} onSubmit={event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      change("price", JSON.stringify([form.get("minPrice"), form.get("maxPrice")]));
    }}>
      <div className="grid grid-cols-2 gap-2">
        <label className="grid gap-1 text-xs">Min price ₹<input name="minPrice" inputMode="decimal" pattern="[0-9]+(\.[0-9]{1,2})?" defaultValue={params.get("minPrice") ?? ""} className={inputStyle} /></label>
        <label className="grid gap-1 text-xs">Max price ₹<input name="maxPrice" inputMode="decimal" pattern="[0-9]+(\.[0-9]{1,2})?" defaultValue={params.get("maxPrice") ?? ""} className={inputStyle} /></label>
      </div>
      <Button type="submit" variant="secondary">Apply price</Button>
    </form>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={params.get("inStock") === "true"}
      onChange={event => change("inStock", event.target.checked ? "true" : "")} />In-stock products</label>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={params.get("onOffer") === "true"}
      onChange={event => change("onOffer", event.target.checked ? "true" : "")} />Products with offers</label>
    {Array.from(specs, ([key, options]) => <fieldset key={key} className="space-y-2 border-t border-border pt-2">
      <legend className="pr-2 text-sm font-medium">{options[0].name}{options[0].unit ? " (" + options[0].unit + ")" : ""}
        <span className="block text-xs font-normal text-muted-foreground">{options[0].group}</span></legend>
      {options.map(option => {
        const checked = selected.some(item => item.key === key && item.value === option.value);
        return <label key={option.value} className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={checked} onChange={() => {
            const next = checked ? selected.filter(item => !(item.key === key && item.value === option.value)) : [...selected, { key, value: option.value }];
            change("specifications", next.length ? JSON.stringify(next) : "");
          }} />{option.label} ({option.count})
        </label>;
      })}
    </fieldset>)}
  </div>;
}

function ProductSearchForm({ search, searchBy, onSearch }: { search: string; searchBy: string; onSearch: (value: string, field: string) => void }) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    onSearch(String(data.get("search") || "").trim(), String(data.get("searchBy") || "all"));
  }
  return <form className="flex flex-wrap gap-2" onSubmit={submit}>
    <select aria-label="Search field" name="searchBy" defaultValue={searchBy} className={inputStyle + " !w-auto"}>
      <option value="all">All fields</option><option value="name">Product name</option><option value="mpn">MPN</option><option value="sku">SKU</option>
    </select>
    <input type="search" name="search" defaultValue={search} aria-label="Search products" maxLength={160}
      className={inputStyle + " min-w-40 flex-1"} placeholder="Search this catalogue" />
    <Button type="submit">Search</Button>
  </form>;
}

function Listing({ scope, emptyTitle }: { scope: Scope; emptyTitle: string }) {
  const search = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const [drawer, setDrawer] = useState(false);
  const params = new URLSearchParams(search.toString());
  const api = new URLSearchParams();
  for (const key of queryKeys) {
    const value = params.get(key);
    if (value) api.set(key, value);
  }
  for (const [key, value] of Object.entries(scope)) if (value) api.set(key, value);
  api.set("limit", "18");
  const facets = new URLSearchParams(api);
  // Count selectable options across this page's fixed scope so choices remain switchable.
  for (const key of ["category", "subcategory", "brand", "availability", "inStock", "onOffer", "minPrice", "maxPrice", "specifications", "page", "limit", "sort"]) {
    if (!(key in scope)) facets.delete(key);
  }
  const products = useQuery({
    queryKey: [...productKey, "public", api.toString()],
    queryFn: async ({ signal }) => (await getApiData("/products?" + api, cardsPage, signal)).data,
    placeholderData: keepPreviousData, staleTime: 0, refetchInterval: 15000,
  });
  const filters = useQuery({
    queryKey: [...productKey, "filters", facets.toString()],
    queryFn: async ({ signal }) => (await getApiData("/products/filters?" + facets, filtersSchema, signal)).data,
    staleTime: 0,
  });
  const list = params.get("view") === "list";
  const page = Math.max(1, Number(params.get("page")) || 1);
  function update(values: Record<string, string>, reset = true) {
    const next = new URLSearchParams(params);
    if (reset) next.delete("page");
    for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    router.replace(pathname + (next.size ? "?" + next : ""), { scroll: false });
  }
  function change(key: string, value: string) {
    if (key === "price") {
      const [minPrice, maxPrice] = JSON.parse(value) as string[];
      update({ minPrice, maxPrice });
    } else if (key === "category" && !scope.subcategory) update({ category: value, subcategory: "" });
    else update({ [key]: value });
  }
  const panel = <FilterPanel scope={scope} params={params} filters={filters.data} change={change} clear={() => update({
    category: "", subcategory: "", brand: "", minPrice: "", maxPrice: "", availability: "", inStock: "", onOffer: "", specifications: "", featured: "",
  })} />;
  return <div className="grid gap-5 lg:grid-cols-[15rem_minmax(0,1fr)]">
    <aside className="hidden self-start rounded-xl border border-border bg-background p-4 lg:block">{panel}</aside>
    <section className="min-w-0 space-y-4">
      <div className="space-y-3 rounded-xl border border-border bg-background p-4">
        <ProductSearchForm key={(params.get("search") ?? "") + ":" + (params.get("searchBy") ?? "")}
          search={params.get("search") ?? ""} searchBy={params.get("searchBy") ?? "all"}
          onSearch={(search, searchBy) => update({ search, searchBy: searchBy === "all" ? "" : searchBy })} />
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" className="lg:hidden" onClick={() => setDrawer(true)}><SlidersHorizontal size={16} aria-hidden="true" />Filters</Button>
          <p role="status" className="mr-auto text-sm text-muted-foreground">{products.data ? products.data.total + " products" : "Loading products…"}</p>
          <label className="flex items-center gap-2 text-sm">Sort
            <select className={inputStyle} value={params.get("sort") ?? "relevance"} onChange={event => update({ sort: event.target.value })}>
              {sorts.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <Button variant="secondary" aria-label="Grid view" aria-pressed={!list} onClick={() => update({ view: "" }, false)}><LayoutGrid size={17} /></Button>
          <Button variant="secondary" aria-label="List view" aria-pressed={list} onClick={() => update({ view: "list" }, false)}><List size={17} /></Button>
        </div>
      </div>
      {drawer && <Modal title="Product filters" close={() => setDrawer(false)}>{panel}<Button className="mt-4 w-full" onClick={() => setDrawer(false)}>Show products</Button></Modal>}
      {products.isPending && <ProductSkeleton />}
      {products.isError && <ErrorState retry={() => void products.refetch()} />}
      {products.data?.items.length === 0 && <EmptyState title={emptyTitle} description="Try a different search or clear the filters." />}
      {products.data && <div className={list ? "grid gap-4" : "grid gap-4 sm:grid-cols-2 xl:grid-cols-3"}>
        {products.data.items.map(product => <ProductCard key={product.id} product={product} list={list} />)}
      </div>}
      {products.data && <Pagination page={page} pages={Math.max(1, Math.ceil(products.data.total / products.data.limit))}
        change={next => update({ page: String(next) }, false)} />}
    </section>
  </div>;
}

export function ProductCatalogue({ scope = {}, emptyTitle = "No products found" }: { scope?: Scope; emptyTitle?: string }) {
  return <Suspense fallback={<ProductSkeleton />}><Listing scope={scope} emptyTitle={emptyTitle} /></Suspense>;
}
