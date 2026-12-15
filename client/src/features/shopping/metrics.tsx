"use client";

import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { rupees } from "@/features/products/model";
import { getApiData } from "@/services/api";

const rank = z.array(z.object({ id: z.uuid(), name: z.string(), count: z.number() }));
const schema = z.object({
  customers: z.number(), cartItems: z.number(), wishCount: z.number(), estimated: z.string(),
  topCart: rank, topWishlist: rank,
});
export function ShoppingMetrics() {
  const query = useQuery({
    queryKey: ["admin", "shopping-metrics"],
    queryFn: async ({ signal }) => (await getApiData("/admin/shopping/metrics", schema, signal)).data,
    retry: false,
  });
  const data = query.data;
  return <section className="space-y-4 border-t pt-4">
    <h2 className="text-xl font-bold">Shopping activity</h2>
    {query.isPending && <p role="status">Loading shopping activity…</p>}
    {query.isError && <div role="alert">Shopping metrics could not be loaded. <Button variant="secondary" onClick={() => void query.refetch()}>Try again</Button></div>}
    {data && <>
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Customers with active carts", data.customers], ["Active cart items", data.cartItems],
          ["Wishlist items", data.wishCount], ["Estimated current cart value", rupees(data.estimated)],
        ].map(([label, value]) => <div key={label} className="rounded-md border p-3">
          <dt className="text-sm text-muted-foreground">{label}</dt><dd className="text-xl font-bold">{value}</dd>
        </div>)}
      </dl>
      <p className="text-sm text-muted-foreground">Estimated cart value reflects currently purchasable items. Revenue is recorded separately.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        {[{ title: "Most frequently added to cart", rows: data.topCart }, { title: "Most frequently wishlisted", rows: data.topWishlist }].map(({ title, rows }) =>
          <section key={title} className="space-y-1 rounded-md border p-3">
            <h3 className="font-semibold">{title}</h3>
            {rows.length ? <ol className="space-y-1">{rows.map(item => <li key={item.id} className="flex justify-between gap-2 text-sm"><span>{item.name}</span><span>{item.count}</span></li>)}</ol>
              : <p className="text-sm text-muted-foreground">No recorded activity.</p>}
          </section>
        )}
      </div>
    </>}
  </section>;
}
