"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { useShopping } from "@/features/shopping/provider";
import type { ProductDetail } from "@/features/products/model";
import { createInput } from "../../../../server/src/modules/checkout/validation";

export const intentKey = "veyon-checkout-intent";
export const currentKey = "veyon-checkout-session";
const intentSchema = z.object({ intent: createInput });
export function getIntent() {
  const raw = sessionStorage.getItem(intentKey);
  if (!raw) return null;
  try { return intentSchema.parse(JSON.parse(raw)).intent; } catch { return null; }
}
type Intent = z.output<typeof createInput>;
export function CartCheckout() {
  const { state, busy } = useShopping();
  const router = useRouter();
  const products = state?.items.filter(row => row.list === "CART" && row.selected && !row.problem) ?? [];
  return <>
    <Button className="w-full" disabled={busy || !products.length} onClick={() => {
      start({ source: "CART", token: crypto.randomUUID(), productIds: products.map(row => row.productId),
        expected: products.map(({ productId, quantity }) => ({ productId, quantity })) });
      router.push("/checkout");
    }}>Proceed to Checkout</Button>
    {!products.length && <p className="text-xs text-muted-foreground">Select an eligible cart item to continue.</p>}
  </>;
}
function start(intent: Intent) {
  sessionStorage.setItem(intentKey, JSON.stringify({ intent }));
  sessionStorage.removeItem(currentKey);
}

export function BuyNow({ product }: { product: ProductDetail }) {
  const { unavailable, loading } = useShopping();
  const router = useRouter();
  const [quantity, setQuantity] = useState(String(product.minOrder));
  if (unavailable || product.rfqOnly || !product.price || product.availability === "OUT_OF_STOCK") return null;
  const requested = Number(quantity);
  const valid = Number.isSafeInteger(requested) && requested >= product.minOrder && requested <= (product.maxOrder ?? 1000000)
    && (requested - product.minOrder) % product.increment === 0;
  return <div className="flex flex-wrap items-end gap-2">
    <label className="text-xs font-semibold">Quantity for Buy Now
      <input className="mt-1 block w-24 rounded border bg-background px-2 py-2 text-sm" type="number"
        min={product.minOrder} max={product.maxOrder ?? 1000000} step={product.increment}
        value={quantity} onChange={event => setQuantity(event.target.value)} />
    </label>
    <Button variant="secondary" disabled={!valid || loading} onClick={() => {
      start({ source: "BUY_NOW", token: crypto.randomUUID(), productId: product.id, quantity: requested });
      router.push("/checkout");
    }}>Buy Now</Button>
  </div>;
}
