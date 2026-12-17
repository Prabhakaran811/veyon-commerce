"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ArrowUpRight, Search, Tags } from "lucide-react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { getApiData } from "@/services/api";
import { usePublicCategories } from "@/features/catalog/catalog-client";
import { CategoryArtwork } from "@/features/catalog/public-categories";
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
  return <form role="search" className="relative order-last flex w-full items-center gap-1 rounded-xl border border-border bg-muted/50 p-1 focus-within:border-primary lg:order-none lg:max-w-xl lg:flex-1"
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
    onKeyDown={event => { if (event.key === "Escape") setOpen(false); }}
    onSubmit={event => {
      event.preventDefault(); setOpen(false);
      if (value.trim()) router.push("/products?search=" + encodeURIComponent(value.trim()));
    }}>
    <input type="search" value={value} maxLength={160} className="min-h-10 min-w-0 flex-1 bg-transparent px-3 text-sm outline-none placeholder:text-muted-foreground" aria-label="Search the product catalogue"
      autoComplete="off" placeholder="Search products, MPN or SKU" onFocus={() => setOpen(true)}
      onChange={event => { setValue(event.target.value); setOpen(true); }} />
    <Button type="submit" className="min-h-10 rounded-lg px-3" aria-label="Submit product search"><Search size={18} aria-hidden="true" /></Button>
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

function useHomeProducts(endpoint: string) {
  return useQuery({
    queryKey: [...productKey, "home", endpoint],
    queryFn: async ({ signal }) => (await getApiData("/products" + (endpoint ? "/" + endpoint : "") + "?limit=4", cardsPage, signal)).data,
    retry: false, staleTime: 0, refetchInterval: 15000,
  });
}

export function HomeHeroProduct() {
  const featured = useHomeProducts("featured");
  const featuredProduct = featured.data?.items.find(product => product.images[0]?.url);
  const catalog = useQuery({
    queryKey: [...productKey, "home", "hero-fallback"],
    enabled: !featured.isPending && !featuredProduct,
    queryFn: async ({ signal }) => (await getApiData("/products?limit=12", cardsPage, signal)).data,
    retry: false,
  });
  const product = featuredProduct ?? catalog.data?.items.find(item => item.images[0]?.url);
  if (!product) return null;
  const image = product.images[0];
  return <Link href={"/products/" + product.slug}
    className="group grid min-w-0 grid-cols-[6rem_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl bg-white p-3 text-slate-900 shadow-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white sm:grid-cols-[9rem_minmax(0,1fr)_auto] sm:gap-4 sm:p-4">
    <ProductImage url={image.url} alt="" eager className="relative size-24 bg-white sm:size-36 [&>img]:absolute [&>img]:inset-0 [&>img]:p-1" />
    <div className="min-w-0 space-y-1.5">
      {product.brand && <p className="text-xs font-bold uppercase tracking-wide text-primary">{product.brand.name}</p>}
      <p className="break-words text-sm font-bold leading-snug group-hover:text-primary sm:text-lg">{product.name}</p>
      {product.mpn && <p className="break-words font-mono text-xs text-slate-600">MPN {product.mpn}</p>}
    </div>
    <ArrowUpRight size={20} className="self-start text-primary" aria-hidden="true" />
  </Link>;
}

export function HomeProductSection({ title, endpoint, filter }: { title: string; endpoint: string; filter?: string }) {
  const query = useHomeProducts(endpoint);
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
  const card = "group grid h-full min-h-20 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5 rounded-xl border border-border p-3 transition-colors hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
  return <section aria-labelledby="home-categories" className="space-y-3 rounded-2xl border border-border bg-background p-3 shadow-sm sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 id="home-categories" className="text-xl font-bold tracking-tight sm:text-2xl">Shop by Category</h2>
      <Button asChild size="sm" variant="ghost"><Link href="/categories">View all categories <ArrowRight size={16} aria-hidden="true" /></Link></Button>
    </div>
    <ul className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
      {data?.items.slice(0, 8).map(category => <li className="min-w-0" key={category.id}>
        <Link href={"/categories/" + category.slug} className={card + " bg-muted/40"}>
          <CategoryArtwork url={category.imageUrl} />
          <span className="break-words text-sm leading-snug font-semibold group-hover:text-primary">{category.name}</span>
          <ArrowUpRight size={16} className="text-primary" aria-hidden="true" />
        </Link>
      </li>)}
      <li className="min-w-0">
        <Link href="/brands" className={card + " border-primary/20 bg-accent text-accent-foreground"}>
          <span className="grid size-14 place-items-center rounded-md bg-background text-primary"><Tags size={23} aria-hidden="true" /></span>
          <span className="text-sm font-bold">Shop by Brand</span>
          <ArrowUpRight size={16} className="text-primary" aria-hidden="true" />
        </Link>
      </li>
    </ul>
  </section>;
}
