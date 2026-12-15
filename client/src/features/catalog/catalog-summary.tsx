"use client";

import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { getApiData } from "@/services/api";
import { adminCatalogKey } from "./taxonomy";
import { withAccess } from "./catalog-client";

export function CatalogSummary() {
  const result = useQuery({
    queryKey: [...adminCatalogKey, "summary"],
    queryFn: async () => (await withAccess(() => getApiData("/admin/catalog/summary",
      z.object({ categories: z.number(), subcategories: z.number(), active: z.number() })))).data,
    retry: false,
  });
  if (result.isError) return <p role="alert" className="text-sm text-destructive">Catalogue summary could not be loaded.</p>;
  return <dl className="grid gap-4 sm:grid-cols-3">
    {([["Categories", result.data?.categories], ["Active categories", result.data?.active], ["Subcategories", result.data?.subcategories]] as const)
      .map(([label, value]) => <div key={label} className="rounded-xl border border-border bg-background p-5">
        <dt className="text-sm text-muted-foreground">{label}</dt><dd className="mt-2 text-3xl font-bold">{value ?? "—"}</dd>
      </div>)}
  </dl>;
}
