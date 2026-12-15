"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useDeferredValue, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState } from "@/components/page-state";
import { PageContainer } from "@/components/store-shell";
import { Pagination } from "@/features/catalog/public-categories";
import { inputStyle } from "@/features/catalog/taxonomy";
import { getApiData } from "@/services/api";
import { BrandArtwork } from "./artwork";
import { brandListSchema, brandsKey, type Brand } from "./model";

function BrandGrid({ items }: { items: Brand[] }) {
  return <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
    {items.map(brand => <li key={brand.id}>
      <Link href={`/brands/${brand.slug}`} className="flex h-full flex-col gap-3 rounded-xl border border-border bg-background p-5 hover:border-primary">
        <BrandArtwork url={brand.logoUrl} className="h-20 w-full" />
        <h3 className="text-lg font-semibold">{brand.name}</h3>
        {brand.shortDescription && <p className="text-sm text-muted-foreground">{brand.shortDescription}</p>}
        <p className="text-sm text-muted-foreground">{brand.productCount} {brand.productCount === 1 ? "product" : "products"}</p>
        <span className="mt-auto flex items-center gap-2 text-sm font-semibold text-primary">View Products <ArrowRight size={16} aria-hidden="true" /></span>
      </Link>
    </li>)}
  </ul>;
}

function Skeleton() {
  return <div role="status" aria-label="Loading brands" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
    {[1, 2, 3, 4].map(key => <div key={key} className="h-48 animate-pulse rounded-xl border border-border bg-background" />)}
  </div>;
}

export function FeaturedBrands({ home = false }: { home?: boolean }) {
  const query = useQuery({
    queryKey: [...brandsKey, "public", "featured"],
    queryFn: async ({ signal }) => (await getApiData("/brands/featured?limit=8", brandListSchema, signal)).data,
    staleTime: 0,
  });
  return <section className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-2xl font-bold tracking-tight">{home ? "Shop by Leading Industrial Brands" : "Featured brands"}</h2>
      {home && <Button asChild variant="secondary"><Link href="/brands">View All Brands <ArrowRight size={16} aria-hidden="true" /></Link></Button>}
    </div>
    {query.isPending && <Skeleton />}
    {query.isError && <ErrorState retry={() => void query.refetch()} />}
    {query.data?.items.length === 0 && <p className="text-sm text-muted-foreground">No featured brands available.</p>}
    {query.data && query.data.items.length > 0 && <BrandGrid items={query.data.items} />}
  </section>;
}

export function BrandDirectory() {
  const [search, setSearch] = useState("");
  const deferred = useDeferredValue(search);
  const [letter, setLetter] = useState("");
  const [sort, setSort] = useState("name");
  const [page, setPage] = useState(1);
  const params = new URLSearchParams({ search: deferred.trim(), page: String(page), limit: "16", sort });
  if (letter) params.set("letter", letter);
  const query = useQuery({
    queryKey: [...brandsKey, "public", params.toString()],
    queryFn: async ({ signal }) => (await getApiData("/brands?" + params, brandListSchema, signal)).data,
    staleTime: 0,
  });
  return <PageContainer className="space-y-8 py-10">
    <div className="space-y-2">
      <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Shop by Brand</h1>
      <p className="max-w-3xl text-muted-foreground">Explore industrial automation products, electrical components and engineering solutions from leading manufacturers.</p>
    </div>
    <FeaturedBrands />
    <section className="space-y-4">
      <h2 className="text-2xl font-bold">Brand directory</h2>
      <div className="space-y-4 rounded-xl border border-border bg-background p-4">
        <div className="grid gap-3 sm:grid-cols-[1fr_14rem]">
          <label className="grid gap-1 text-sm">Search brands<input className={inputStyle} value={search} maxLength={120}
            onChange={event => { setSearch(event.target.value); setPage(1); }} /></label>
          <label className="grid gap-1 text-sm">Sort by<select className={inputStyle} value={sort} onChange={event => { setSort(event.target.value); setPage(1); }}>
            <option value="name">Name, A to Z</option><option value="name-desc">Name, Z to A</option>
          </select></label>
        </div>
        <div aria-label="Filter by first letter" role="group" className="flex flex-wrap gap-1">
          {["All", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].map(option => {
            const value = option === "All" ? "" : option;
            return <button key={option} aria-pressed={letter === value} type="button"
              className="min-h-9 min-w-8 rounded border border-border px-2 text-sm hover:bg-muted aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground"
              onClick={() => { setLetter(value); setPage(1); }}>{option}</button>;
          })}
        </div>
      </div>
      {query.isPending && <Skeleton />}
      {query.isError && <ErrorState retry={() => void query.refetch()} />}
      {query.data?.items.length === 0 && <EmptyState title="No brands found" description="Try a different search or letter filter." />}
      {query.data && query.data.items.length > 0 && <BrandGrid items={query.data.items} />}
      {query.data && <Pagination page={page} pages={Math.max(1, Math.ceil(query.data.total / query.data.limit))} change={setPage} />}
    </section>
  </PageContainer>;
}
