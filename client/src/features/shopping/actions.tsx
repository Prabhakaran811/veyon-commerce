"use client";

import Link from "next/link";
import { Heart, ShoppingCart } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Product } from "@/features/products/model";
import { useShopping } from "./provider";

export function ProductShopping({ product }: { product: Product }) {
  const { state, perform, busy, loading, unavailable } = useShopping();
  const inCart = state?.items.some(row => row.productId === product.id && row.list === "CART");
  const saved = Boolean(state?.items.some(row => row.productId === product.id && row.list === "WISHLIST"));
  const blockedReason = product.rfqOnly ? "This item is available by quote only."
    : !product.price ? "A selling price is unavailable."
      : product.availability === "OUT_OF_STOCK" ? "This item is currently out of stock." : null;
  if (unavailable) return null;
  return <div className="flex flex-wrap items-center gap-2">
    {inCart ? <Button asChild variant="secondary" size="sm"><Link href="/cart">Go to cart</Link></Button>
      : <Button size="sm" disabled={busy || loading || Boolean(blockedReason)}
        onClick={() => void perform({ type: "add", productId: product.id, list: "CART" }, "Added to cart")}>Add to Cart</Button>}
    <Button size="sm" variant="secondary" aria-pressed={saved} title={saved ? "Remove from wishlist" : "Save to wishlist"}
      aria-label={saved ? "Remove from wishlist" : "Save to wishlist"} disabled={busy || loading}
      onClick={() => void perform(saved ? { type: "remove", productIds: [product.id], list: "WISHLIST" }
        : { type: "add", productId: product.id, list: "WISHLIST" }, saved ? "Removed from wishlist" : "Added to wishlist")}>
      <Heart size={17} className={saved ? "fill-current text-primary" : undefined} aria-hidden="true" />
    </Button>
    {blockedReason && <p className="basis-full text-xs text-muted-foreground">{blockedReason}</p>}
  </div>;
}

export function ShoppingLinks({ openCart }: { openCart: () => void }) {
  const { cartCount, wishlistCount, unavailable } = useShopping();
  if (unavailable) return null;
  return <nav aria-label="Shopping" className="flex items-center gap-3">
    <Link href="/wishlist" aria-label={"Wishlist, " + wishlistCount + " products"} className="flex items-center gap-1.5 rounded-md p-2 hover:bg-muted">
      <Heart size={20} aria-hidden="true" /><span aria-hidden="true" className="text-xs font-bold">{wishlistCount || ""}</span>
    </Link>
    <button onClick={openCart} aria-label={"Shopping cart, " + cartCount + " items"} className="flex items-center gap-1.5 rounded-md p-2 hover:bg-muted">
      <ShoppingCart size={20} aria-hidden="true" /><span aria-hidden="true" className="text-xs font-bold">{cartCount || ""}</span>
    </button>
  </nav>;
}
