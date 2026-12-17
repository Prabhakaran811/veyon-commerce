"use client";

import Link from "next/link";
import { ArrowUpRight, Heart, ShoppingCart } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Product } from "@/features/products/model";
import { useShopping } from "./provider";

export function ProductShopping({ product, card = false }: { product: Product; card?: boolean }) {
  const { state, perform, busy, loading, unavailable } = useShopping();
  const inCart = state?.items.some(row => row.productId === product.id && row.list === "CART");
  const saved = Boolean(state?.items.some(row => row.productId === product.id && row.list === "WISHLIST"));
  const blockedReason = product.rfqOnly ? "This item is available by quote only."
    : !product.price ? "A selling price is unavailable."
      : product.availability === "OUT_OF_STOCK" ? "This item is currently out of stock." : null;
  const quoteDetails = <Button asChild variant="secondary" size="sm" className="flex-1">
    <Link href={"/products/" + product.slug}>View quote details <ArrowUpRight size={15} aria-hidden="true" /></Link>
  </Button>;
  if (unavailable) return card && product.rfqOnly ? quoteDetails : null;
  return <div className={card ? "flex items-stretch gap-2" : "flex flex-wrap items-center gap-2"}>
    {card && product.rfqOnly ? quoteDetails : inCart
      ? <Button asChild variant="secondary" size="sm" className={card ? "flex-1" : undefined}><Link href="/cart"><ShoppingCart size={16} aria-hidden="true" />Go to cart</Link></Button>
      : <Button size="sm" className={card ? "flex-1" : undefined} disabled={busy || loading || Boolean(blockedReason)}
        onClick={() => void perform({ type: "add", productId: product.id, list: "CART" }, "Added to cart")}><ShoppingCart size={16} aria-hidden="true" />Add to cart</Button>}
    <Button size="sm" variant="secondary" aria-pressed={saved} title={saved ? "Remove from wishlist" : "Save to wishlist"}
      aria-label={saved ? "Remove from wishlist" : "Save to wishlist"} disabled={busy || loading}
      onClick={() => void perform(saved ? { type: "remove", productIds: [product.id], list: "WISHLIST" }
        : { type: "add", productId: product.id, list: "WISHLIST" }, saved ? "Removed from wishlist" : "Added to wishlist")}>
      <Heart size={17} className={saved ? "fill-current text-primary" : undefined} aria-hidden="true" />
    </Button>
    {!card && blockedReason && <p className="basis-full text-xs text-muted-foreground">{blockedReason}</p>}
  </div>;
}

export function ShoppingLinks({ openCart }: { openCart: () => void }) {
  const { cartCount, wishlistCount, unavailable } = useShopping();
  if (unavailable) return null;
  const actionClass = "relative grid size-9 place-items-center rounded-lg hover:bg-muted hover:text-primary sm:size-10";
  const countClass = "absolute top-0 right-0 min-w-4 rounded-full bg-primary px-1 text-center text-[10px] leading-4 font-bold text-primary-foreground";
  return <nav aria-label="Shopping" className="flex items-center gap-0.5 sm:gap-1">
    <Link href="/wishlist" aria-label={"Wishlist, " + wishlistCount + " products"} title="Wishlist" className={actionClass}>
      <Heart size={20} aria-hidden="true" />{wishlistCount>0&&<span aria-hidden="true" className={countClass}>{wishlistCount}</span>}
    </Link>
    <button type="button" onClick={openCart} aria-label={"Shopping cart, " + cartCount + " items"} title="Cart" className={actionClass}>
      <ShoppingCart size={20} aria-hidden="true" />{cartCount>0&&<span aria-hidden="true" className={countClass}>{cartCount}</span>}
    </button>
  </nav>;
}
