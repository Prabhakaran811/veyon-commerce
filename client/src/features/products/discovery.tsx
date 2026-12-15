"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { getApiData } from "@/services/api";
import { inputStyle } from "@/features/catalog/taxonomy";
import { usePublicCategories } from "@/features/catalog/catalog-client";
import { ProductCard, ProductImage, ProductPrice } from "./card";
import { cardSchema, cardsPage, productKey } from "./model";
import { ProductSkeleton } from "./catalog";

export function HeaderProductSearch() {
  const [value, setValue] = useState("");
  const [term, setTerm] = useState("");
  const [open, setOpen] = useState(false);
  const router = useRouter();
  useEffect(() => {
    const timeout = setTimeout(() => setTerm(value.trim()), 300);
    return () => clearTimeout(timeout);
  }, [value]);
  const query = useQuery({
    queryKey: [...productKey, "suggestions", term], enabled: open && term.length >= 2, retry: false,
    queryFn: async ({ signal }) => (await getApiData("/products/search/suggestions?search=" + encodeURIComponent(term), z.array(cardSchema), signal)).data,
    staleTime: 0,
  });
  return <form role="search" className="relative order-last flex w-full items-center gap-2 lg:order-none lg:max-w-lg lg:flex-1"
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
    onKeyDown={event => { if (event.key === "Escape") setOpen(false); }}
    onSubmit={event => {
      event.preventDefault(); setOpen(false);
      if (value.trim()) router.push("/products?search=" + encodeURIComponent(value.trim()));
    }}>
    <input type="search" value={value} maxLength={160} className={inputStyle} aria-label="Search the product catalogue"
      autoComplete="off" placeholder="Search products, MPN or SKU" onFocus={() => setOpen(true)}
      onChange={event => { setValue(event.target.value); setOpen(true); }} />
    <Button type="submit" aria-label="Submit product search"><Search size={17} /></Button>
    {open && term === value.trim() && query.data && query.data.length > 0 && <ul className="absolute inset-x-0 top-full z-30 mt-1 max-h-96 overflow-auto rounded-lg border border-border bg-background p-2 shadow-lg">
      {query.data.map(product => <li key={product.id}><Link href={"/products/" + product.slug} onClick={() => setOpen(false)}
        prefetch={false} className="flex items-center gap-3 rounded p-2 hover:bg-muted">
        <ProductImage url={product.images[0]?.url} alt="" className="size-10 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{product.name}</p>
          <p className="truncate text-xs text-muted-foreground">{product.brand?.name} {product.mpn ? "· " + product.mpn : ""}</p>
        </div><ProductPrice product={product} />
      </Link></li>)}
    </ul>}
  </form>;
}

export function HomeProductSection({ title, endpoint, filter }: { title: string; endpoint: string; filter?: string }) {
  const query = useQuery({
    queryKey: [...productKey, "home", endpoint],
    queryFn: async ({ signal }) => (await getApiData("/products/" + endpoint + "?limit=4", cardsPage, signal)).data,
    retry: false, staleTime: 0, refetchInterval: 15000,
  });
  if (query.isError || query.data?.items.length === 0) return null;
  const href = "/products" + (filter ? "?" + filter : "");
  return <section className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-2xl font-bold">{title}</h2><Button asChild variant="secondary"><Link href={href}>View products</Link></Button>
    </div>
    {query.isPending ? <ProductSkeleton /> : <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {query.data?.items.map(product => <ProductCard key={product.id} product={product} />)}
    </div>}
  </section>;
}

export function HomeCategories() {
  const { data } = usePublicCategories();
  if (!data?.items.length) return null;
  return <section className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-2xl font-bold">Shop by Category</h2>
      <Button asChild variant="secondary"><Link href="/categories">View all categories</Link></Button>
    </div>
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {data.items.slice(0, 8).map(category => <li key={category.id}>
        <Link href={"/categories/" + category.slug} className="block rounded-lg border border-border bg-background p-4 font-semibold hover:border-primary">{category.name}</Link>
      </li>)}
    </ul>
  </section>;
}
