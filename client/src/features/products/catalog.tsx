"use client";

import { Suspense, useState, type FormEvent } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowDownUp, ChevronDown, LayoutGrid, List, Search, SlidersHorizontal, X } from "lucide-react";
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
const filterKeys = ["category", "subcategory", "brand", "minPrice", "maxPrice", "availability", "inStock", "onOffer", "featured", "newArrival", "specifications"];
const facetLabels = {category:"Category",subcategory:"Subcategory",brand:"Brand",availability:"Availability"} as const;
const facetSources = {category:"categories",subcategory:"subcategories",brand:"brands",availability:"availability"} as const;
type Facet = keyof typeof facetLabels;
const optionName = (key:Facet, value:string) => key==="availability" ? stockLabels[value as keyof typeof stockLabels] ?? value : value;
const gridStyle = "grid gap-4 min-[540px]:grid-cols-2 xl:grid-cols-3";
function parseSpecs(value: string | null): Spec[] {
  try {
    const result: unknown = JSON.parse(value ?? "[]");
    if (Array.isArray(result)) return result.filter(item => typeof item?.key === "string" && typeof item?.value === "string").slice(0, 24);
  } catch {}
  return [];
}

export function ProductSkeleton() {
  return <div role="status" aria-label="Loading products" className={gridStyle}>
    {[1, 2, 3].map(key => <div key={key} className="overflow-hidden rounded-2xl border border-border bg-background motion-safe:animate-pulse">
      <div className="aspect-[4/3] bg-muted" /><div className="space-y-3 p-4"><div className="h-4 w-2/3 rounded bg-muted" /><div className="h-4 w-1/3 rounded bg-muted" /></div>
    </div>)}
  </div>;
}

function FacetOptions({name, items, selected, onSelect}:{
  name:Facet; items:ProductFilters["categories"]; selected:string; onSelect:(value:string)=>void;
}) {
  const [expanded,setExpanded]=useState(false);
  const options=selected&&!items.some(item=>item.value===selected)
    ? [{value:selected,label:selected,count:undefined},...items] : items;
  const visible=expanded?options:options.filter((item,index)=>index<5||item.value===selected);
  if(!options.length)return null;
  return <details open className="group border-t border-border px-4 py-3">
    <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-bold [&::-webkit-details-marker]:hidden">
      {facetLabels[name]}<ChevronDown size={16} className="rotate-[-90deg] text-muted-foreground transition group-open:rotate-0" aria-hidden="true" />
    </summary>
    <div className="mt-2 grid gap-1">
      {visible.map(item=><button key={item.value} type="button" aria-pressed={item.value===selected} onClick={()=>onSelect(item.value===selected?"":item.value)}
        className="flex items-center gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-muted aria-pressed:bg-accent aria-pressed:font-semibold aria-pressed:text-accent-foreground">
        <span aria-hidden="true" className="grid size-4 shrink-0 place-items-center rounded-full border border-current">{item.value===selected&&<span className="size-2 rounded-full bg-current" />}</span>
        <span className="min-w-0 flex-1 break-words">{optionName(name,item.label)}</span>
        {item.count!==undefined&&<span className="text-xs tabular-nums text-muted-foreground">{item.count}</span>}
      </button>)}
      {options.length>5&&<button type="button" className="justify-self-start px-2 py-1 text-xs font-semibold text-primary hover:underline" onClick={()=>setExpanded(!expanded)}>
        {expanded?"Show fewer": "Show all "+options.length}
      </button>}
    </div>
  </details>;
}

function FilterPanel({ scope, filters, params, change, clear }: {
  scope: Scope; filters?: ProductFilters; params: URLSearchParams; change: (key: string, value: string) => void; clear: () => void;
}) {
  const selected = parseSpecs(params.get("specifications"));
  const specs = new Map<string, ProductFilters["specifications"]>();
  for (const item of filters?.specifications ?? []) specs.set(item.key, [...(specs.get(item.key) ?? []), item]);
  return <div>
    <div className="flex items-center justify-between gap-2 px-4 py-4"><h2 className="flex items-center gap-2 font-bold"><SlidersHorizontal size={17} aria-hidden="true" />Filters</h2>
      <button type="button" className="text-xs font-semibold text-primary hover:underline" onClick={clear}>Clear all</button>
    </div>
    {(Object.keys(facetLabels) as Facet[]).filter(key=>!(key in scope)).map(key=>
      <FacetOptions key={key} name={key} items={filters?.[facetSources[key]]??[]} selected={params.get(key)??""} onSelect={value=>change(key,value)} />)}
    <form className="space-y-2 border-t border-border p-4" key={(params.get("minPrice") ?? "") + "/" + (params.get("maxPrice") ?? "")} onSubmit={event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      change("price", JSON.stringify([form.get("minPrice"), form.get("maxPrice")]));
    }}>
      <p className="text-sm font-bold">Price range</p>
      <div className="grid grid-cols-2 gap-2">
        <label className="grid gap-1 text-xs">Min price ₹<input name="minPrice" inputMode="decimal" pattern="[0-9]+(\.[0-9]{1,2})?" defaultValue={params.get("minPrice") ?? ""} className={inputStyle} /></label>
        <label className="grid gap-1 text-xs">Max price ₹<input name="maxPrice" inputMode="decimal" pattern="[0-9]+(\.[0-9]{1,2})?" defaultValue={params.get("maxPrice") ?? ""} className={inputStyle} /></label>
      </div>
      <Button type="submit" size="sm" variant="secondary" className="w-full">Apply price</Button>
    </form>
    <div className="space-y-3 border-t border-border p-4">
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={params.get("inStock") === "true"}
      onChange={event => change("inStock", event.target.checked ? "true" : "")} />In-stock products</label>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={params.get("onOffer") === "true"}
      onChange={event => change("onOffer", event.target.checked ? "true" : "")} />Products with offers</label>
    </div>
    {Array.from(specs, ([key, options]) => <fieldset key={key} className="mx-4 space-y-2 border-t border-border pb-4 pt-2">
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
  return <form role="search" aria-label="Catalog search" onSubmit={submit}
    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-1 rounded-xl border border-border bg-muted/45 p-1.5 focus-within:border-primary/60 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
    <div className="relative col-span-2 border-b border-border sm:col-span-1 sm:border-r sm:border-b-0">
      <select aria-label="Search field" name="searchBy" defaultValue={searchBy}
        className="h-10 w-full appearance-none rounded-lg bg-transparent pr-8 pl-3 text-sm font-semibold text-foreground focus-visible:outline-2 focus-visible:outline-ring">
        <option value="all">All fields</option><option value="name">Product name</option><option value="mpn">MPN</option><option value="sku">SKU</option>
      </select>
      <ChevronDown size={15} aria-hidden="true" className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground" />
    </div>
    <label className="flex min-w-0 items-center gap-2 px-2 sm:px-3">
      <Search size={18} aria-hidden="true" className="shrink-0 text-muted-foreground" />
      <input type="search" name="search" defaultValue={search} aria-label="Search products" maxLength={160}
        className="min-h-11 w-full min-w-0 rounded-md bg-transparent px-1 text-sm placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring"
        placeholder="Search name, MPN or SKU" />
    </label>
    <Button type="submit" className="rounded-lg px-3 sm:px-5">Search</Button>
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
  const clear = () => update(Object.fromEntries(filterKeys.map(key=>[key,""])));
  const panel = <FilterPanel scope={scope} params={params} filters={filters.data} change={change} clear={clear} />;
  const chips: {key:string;label:string;remove:()=>void}[] = (Object.keys(facetLabels) as Facet[]).flatMap(key=>{
    const value=params.get(key);
    if(!value||key in scope)return [];
    const label=filters.data?.[facetSources[key]].find(item=>item.value===value)?.label??value;
    return [{key,label:optionName(key,label),remove:()=>change(key,"")}];
  });
  for (const [key,label] of [["inStock","In stock"],["onOffer","Offers"],["featured","Featured"],["newArrival","New arrivals"]]) {
    if(params.get(key)==="true")chips.push({key,label,remove:()=>change(key,"")});
  }
  const minimum=params.get("minPrice"),maximum=params.get("maxPrice");
  if(minimum||maximum)chips.push({key:"price",label:minimum&&maximum?`₹${minimum}–₹${maximum}`:minimum?`From ₹${minimum}`:`Up to ₹${maximum}`,
    remove:()=>update({minPrice:"",maxPrice:""})});
  const selectedSpecs=parseSpecs(params.get("specifications"));
  selectedSpecs.forEach(({key,value},index)=>{
    const option=filters.data?.specifications.find(item=>item.key===key&&item.value===value);
    chips.push({key:`spec-${index}`,label:option?`${option.name}: ${option.label}`:`${key}: ${value}`,remove:()=>{
      const remaining=selectedSpecs.filter((_,position)=>position!==index);
      change("specifications",remaining.length?JSON.stringify(remaining):"");
    }});
  });
  return <div className="grid gap-4 lg:grid-cols-[16rem_minmax(0,1fr)]">
    <aside aria-label="Product filters" className="hidden self-start rounded-2xl border border-border bg-background lg:block">{panel}</aside>
    <section className="@container min-w-0 space-y-3">
      <div className="rounded-xl border border-border bg-background p-2.5 shadow-sm">
        <div className="grid items-center gap-2.5 @min-[50rem]:grid-cols-[minmax(0,1fr)_auto]">
        <ProductSearchForm key={(params.get("search") ?? "") + ":" + (params.get("searchBy") ?? "")}
          search={params.get("search") ?? ""} searchBy={params.get("searchBy") ?? "all"}
          onSearch={(search, searchBy) => update({ search, searchBy: searchBy === "all" ? "" : searchBy })} />
        <div className="flex flex-wrap items-center justify-between gap-2 @min-[50rem]:justify-end">
          <div className="flex min-w-0 items-center gap-2">
            <Button size="sm" variant="secondary" className="lg:hidden" onClick={() => setDrawer(true)}><SlidersHorizontal size={16} aria-hidden="true" />Filters{chips.length>0&&` (${chips.length})`}</Button>
            <p role="status" className="text-sm font-bold tabular-nums">{products.isPlaceholderData ? "Updating results…" : products.data ? new Intl.NumberFormat("en-IN").format(products.data.total) + (products.data.total===1?" product":" products") : products.isError?"Products unavailable":"Loading products…"}</p>
          </div>
          <div className="flex max-w-full flex-wrap items-center gap-2">
          <label className="relative flex min-w-0 items-center text-sm">
            <ArrowDownUp size={15} aria-hidden="true" className="pointer-events-none absolute left-3 text-muted-foreground" />
            <select aria-label="Sort products" className="h-10 max-w-full appearance-none rounded-lg border border-border bg-background pr-8 pl-9 font-medium hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring" value={params.get("sort") ?? "relevance"} onChange={event => update({ sort: event.target.value })}>
              {sorts.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <ChevronDown size={14} aria-hidden="true" className="pointer-events-none absolute right-2.5 text-muted-foreground" />
          </label>
          <div className="flex gap-0.5 rounded-lg bg-muted p-0.5" aria-label="Product layout" role="group">
            <Button size="sm" className="w-9 px-0 aria-pressed:bg-primary aria-pressed:text-primary-foreground" variant="ghost" aria-label="Grid view" title="Grid view" aria-pressed={!list} onClick={() => update({ view: "" }, false)}><LayoutGrid size={17} aria-hidden="true" /></Button>
            <Button size="sm" className="w-9 px-0 aria-pressed:bg-primary aria-pressed:text-primary-foreground" variant="ghost" aria-label="List view" title="List view" aria-pressed={list} onClick={() => update({ view: "list" }, false)}><List size={17} aria-hidden="true" /></Button>
          </div>
          </div>
        </div>
        </div>
        {chips.length>0&&<div aria-label="Active filters" className="mt-2.5 flex flex-wrap gap-2 border-t border-border pt-2.5">
          {chips.map(chip=><button key={chip.key} type="button" aria-label={`Remove filter ${chip.label}`} onClick={chip.remove}
            className="inline-flex max-w-full items-center gap-2 rounded-full border border-primary/20 bg-accent px-3 py-1.5 text-xs font-semibold text-accent-foreground hover:border-primary">
            <span className="truncate">{chip.label}</span><X className="shrink-0" size={14} aria-hidden="true" />
          </button>)}
          <button type="button" onClick={clear} className="px-2 text-xs font-semibold text-primary hover:underline">Clear all</button>
        </div>}
      </div>
      {drawer && <Modal title="Product filters" close={() => setDrawer(false)}>{panel}<Button className="mt-4 w-full" onClick={() => setDrawer(false)}>Show products</Button></Modal>}
      {products.isPending && <ProductSkeleton />}
      {products.isError && <ErrorState retry={() => void products.refetch()} />}
      {products.data?.items.length === 0 && <EmptyState title={emptyTitle} description="Try a different search or clear the filters." />}
      {products.data && <div aria-busy={products.isPlaceholderData} className={list ? "grid gap-4" : gridStyle}>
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
