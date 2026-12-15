"use client";

import Link from "next/link";
import { ArrowRight, Layers3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorState, EmptyState } from "@/components/page-state";
import { PageContainer } from "@/components/store-shell";
import { useState } from "react";
import { usePublicCategories } from "./catalog-client";
import type { PublicCategory } from "./taxonomy";

export function CategoryArtwork({ url }: { url: string | null }) {
  return url ? (
    // The server supplies a public Supabase object URL. Keep image requests in the browser.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-14 rounded-md border border-border object-cover" />
  ) : <span className="grid size-14 place-items-center rounded-md bg-accent text-primary"><Layers3 size={23} aria-hidden="true" /></span>;
}

export function SubcategoryGrid({ category }: { category: PublicCategory }) {
  if (category.subcategories.length === 0) return <p className="text-sm text-muted-foreground">No subcategories are available yet.</p>;
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {category.subcategories.map(item => (
        <li key={item.id}>
          <Link href={`/categories/${category.slug}/${item.slug}`} className="flex h-full items-start gap-3 rounded-md border border-border px-4 py-4 hover:border-primary hover:bg-muted">
            <div className="flex-1">
              <p className="font-semibold">{item.name}</p>
              <p className="mt-1 text-sm text-muted-foreground">{item.productCount} {item.productCount === 1 ? "product" : "products"}</p>
            </div>
            <ArrowRight size={16} className="mt-1 shrink-0 text-primary" aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function PublicCategories() {
  const [page, setPage] = useState(1);
  const categories = usePublicCategories(page);
  return (
    <PageContainer className="space-y-7 py-10">
      <div className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Industrial Product Categories</h1>
        <p className="max-w-3xl text-muted-foreground">Explore our complete range of industrial automation products, electrical components, sensors, instrumentation, industrial communication and wiring accessories.</p>
      </div>
      {categories.isPending && <div className="h-52 animate-pulse rounded-xl border border-border bg-background" role="status" aria-label="Loading categories" />}
      {categories.isError && <ErrorState retry={() => void categories.refetch()} />}
      {categories.data?.items.length === 0 && <EmptyState title="No categories available" description="Published categories will appear here." />}
      {categories.data?.items.map(category => (
        <section key={category.id} className="space-y-5 rounded-xl border border-border bg-background p-5 sm:p-7">
          <div className="flex flex-wrap items-center gap-4">
            <CategoryArtwork url={category.imageUrl} />
            <div className="min-w-52 flex-1">
              <h2 className="text-xl font-semibold">{category.name}</h2>
              {category.shortDescription && <p className="mt-1 text-sm text-muted-foreground">{category.shortDescription}</p>}
            </div>
            <Button asChild variant="secondary"><Link href={`/categories/${category.slug}`} aria-label={`Browse all ${category.name}`}>Browse All <ArrowRight size={16} /></Link></Button>
          </div>
          <SubcategoryGrid category={category} />
        </section>
      ))}
      <Pagination page={page} pages={Math.max(1, Math.ceil((categories.data?.total ?? 0) / 20))} change={setPage} />
    </PageContainer>
  );
}

export function Pagination({ page, pages, change }: { page: number; pages: number; change: (page: number) => void }) {
  if (page === 1 && pages === 1) return null;
  return (
    <nav aria-label="Pagination" className="flex flex-wrap items-center gap-3 text-sm">
      <Button variant="secondary" disabled={page <= 1} onClick={() => change(page - 1)}>Previous</Button>
      <span>Page {page} of {pages}</span>
      <Button variant="secondary" disabled={page >= pages} onClick={() => change(page + 1)}>Next</Button>
    </nav>
  );
}
