"use client";

import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { usePublicCategories } from "./catalog-client";

export function CategoryNav() {
  const { data } = usePublicCategories();
  return (
    <details className="relative">
      <summary className="flex cursor-pointer list-none items-center gap-1 py-1 hover:text-primary [&::-webkit-details-marker]:hidden">
        Categories <ChevronDown size={14} aria-hidden="true" />
      </summary>
      <div className="absolute left-0 z-20 mt-2 grid max-h-80 w-64 gap-1 overflow-auto rounded-md border border-border bg-background p-2 shadow-lg">
        <Link className="rounded px-3 py-2 hover:bg-muted" href="/categories">All categories</Link>
        {data?.items.map(category => <Link className="rounded px-3 py-2 hover:bg-muted" key={category.id} href={`/categories/${category.slug}`}>{category.name}</Link>)}
      </div>
    </details>
  );
}
