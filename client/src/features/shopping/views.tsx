"use client";

import Link from "next/link";
import { useRef, useState, type ReactNode } from "react";
import { Minus, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Availability, ProductImage, ProductPrice } from "@/features/products/card";
import { rupees, stock, stockLabels } from "@/features/products/model";
import { ShoppingLinks } from "./actions";
import { CartCheckout } from "@/features/checkout/entry";
import { useShopping } from "./provider";
import type { List, ShoppingItem, Summary } from "./model";

const control = "rounded-md border border-border bg-background px-3 py-2 text-sm";
const panel = "rounded-xl border border-border bg-background p-4 sm:p-5";
const route = (row: ShoppingItem) => "/products/" + row.product?.slug;
const addedDate = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" });

function ItemDetails({ row }: { row: ShoppingItem }) {
  const product = row.product;
  if (!product) return <div className="flex-1"><strong>Unavailable product</strong><p className="text-sm text-muted-foreground">{row.problem}</p></div>;
  const image = product.images[0];
  return <>
    <Link href={route(row)} className="w-24 shrink-0 self-start sm:w-32" aria-label={product.name}>
      <ProductImage url={image?.url} alt={image?.alt} className="aspect-square w-full" />
    </Link>
    <div className="min-w-0 flex-1 space-y-1">
      <p className="text-xs font-semibold uppercase text-muted-foreground">{product.brand?.name}</p>
      <Link href={route(row)} className="block font-semibold hover:text-primary">{product.name}</Link>
      <p className="break-words text-xs text-muted-foreground">SKU {product.sku}{product.mpn && " · MPN " + product.mpn}</p>
      <Availability status={product.availability} />
      <ProductPrice product={product} />
      {product.dispatch && <p className="text-xs text-muted-foreground">Dispatch {product.dispatch}</p>}
      {row.list === "WISHLIST" ? <p className="text-xs text-muted-foreground">Added {addedDate.format(new Date(row.addedAt))}</p>
        : <p className="text-xs text-muted-foreground">Minimum {product.minOrder} · Steps of {row.increment}</p>}
      {row.problem && <p className="text-sm text-destructive">{row.problem}</p>}
    </div>
  </>;
}

function Quantity({ row }: { row: ShoppingItem }) {
  const { perform, busy } = useShopping();
  const [draft, setDraft] = useState(String(row.quantity));
  const minimum = row.product?.minOrder ?? 1;
  const valid = (number: number) => Number.isInteger(number) && number >= minimum && number <= row.maximum && (number - minimum) % row.increment === 0;
  async function change(number: number) {
    if (!valid(number) || number === row.quantity ||
        !await perform({ type: "quantity", productId: row.productId, quantity: number }, "Quantity updated")) setDraft(String(row.quantity));
  }
  return <form className="flex items-center gap-1" onSubmit={event => { event.preventDefault(); void change(Number(draft)); }}>
    <Button size="sm" variant="secondary" type="button" disabled={busy || !valid(row.quantity - row.increment)}
      aria-label="Decrease quantity" onClick={() => void change(row.quantity - row.increment)}><Minus size={15} /></Button>
    <input aria-label="Quantity" className={control + " w-20 text-center"} type="number" value={draft} min={minimum} max={row.maximum}
      step={row.increment} disabled={busy || !row.maximum} onChange={event => setDraft(event.target.value)} onBlur={() => void change(Number(draft))} />
    <Button size="sm" variant="secondary" type="button" disabled={busy || !valid(row.quantity + row.increment)}
      aria-label="Increase quantity" onClick={() => void change(row.quantity + row.increment)}><Plus size={15} /></Button>
  </form>;
}

function ItemActions({ row }: { row: ShoppingItem }) {
  const { perform, busy } = useShopping();
  const productIds = [row.productId];
  const to = (list: List, keep = false) => {
    const label = list === "CART" ? "cart" : list === "WISHLIST" ? "wishlist" : "saved for later";
    void perform({ type: "transfer", productIds, from: row.list, to: list, keep }, (keep ? "Added to " : "Moved to ") + label);
  };
  return <div className="flex flex-wrap gap-2">
    {row.list === "WISHLIST" && row.product && <Button asChild size="sm" variant="secondary"><Link href={route(row)}>View Product</Link></Button>}
    {row.list === "WISHLIST" && <Button size="sm" disabled={busy || Boolean(row.problem)} onClick={() => to("CART", true)}>Add to Cart</Button>}
    {row.list !== "CART" && <Button size="sm" variant="secondary" disabled={busy || Boolean(row.problem)} onClick={() => to("CART")}>Move to Cart</Button>}
    {row.list !== "WISHLIST" && <Button size="sm" variant="secondary" disabled={busy || !row.product} onClick={() => to("WISHLIST")}>Move to Wishlist</Button>}
    {row.list === "CART" && <Button size="sm" variant="secondary" disabled={busy} onClick={() => to("SAVED")}>Save for Later</Button>}
    <Button size="sm" variant="ghost" disabled={busy} onClick={() => void perform({ type: "remove", productIds, list: row.list }, "Product removed")}>Remove</Button>
  </div>;
}

function ItemCard({ row, checkbox }: { row: ShoppingItem; checkbox?: ReactNode }) {
  const { perform, busy } = useShopping();
  return <li className={panel + " space-y-4"}>
    <div className="flex items-start gap-3">{checkbox}<ItemDetails row={row} /></div>
    {row.list === "CART" && <div className="flex flex-wrap items-center justify-between gap-3">
      {row.product && <Quantity key={row.quantity} row={row} />}
      <strong>{row.subtotal !== null ? rupees(row.subtotal) : "Unavailable"}</strong>
    </div>}
    {row.priceChanged && <p className="text-sm text-primary">The price has changed. Your summary reflects the latest price.
      <button className="ml-2 underline" disabled={busy} onClick={() => void perform({ type: "acknowledge", productId: row.productId })}>Dismiss</button>
    </p>}
    <ItemActions row={row} />
  </li>;
}

function PriceSummary({ summary }: { summary: Summary }) {
  const amounts = [
    ["Price (" + summary.itemQuantity + " items)", rupees(summary.totalMrp)],
    ["Regular selling subtotal", rupees(summary.regularSubtotal)],
    ["Product discount", "−" + rupees(summary.productDiscount)],
    ["Additional offer savings", "−" + rupees(summary.offerSavings)],
    ["Subtotal before GST", rupees(summary.subtotal)],
    ...summary.gstBreakdown.map(({ rate, amount }) => ["GST " + Number(rate) + "%", rupees(amount)]),
    ["Delivery charges", "Calculated at checkout"],
  ];
  return <div className="space-y-3">
    <p className="text-sm text-muted-foreground">{summary.distinctProducts} eligible products selected</p>
    <dl className="space-y-2 text-sm">{amounts.map(([label, amount]) => <div key={label} className="flex justify-between gap-3">
      <dt>{label}</dt><dd className="text-right font-medium">{amount}</dd>
    </div>)}
      <div className="flex justify-between gap-3 border-t pt-3 font-bold"><dt>Total before delivery</dt><dd>{rupees(summary.total)}</dd></div>
    </dl>
    {Number(summary.savings) > 0 && <p className="text-sm font-semibold text-primary">You will save {rupees(summary.savings)} on these products.</p>}
  </div>;
}

function Empty({ wishlist }: { wishlist: boolean }) {
  return <div className={panel + " space-y-3 py-10 text-center"}>
    <h2 className="text-xl font-bold">{wishlist ? "Your wishlist is empty" : "Your cart is empty"}</h2>
    <p className="text-muted-foreground">{wishlist ? "Save your favourite industrial products for future purchases." : "Explore our industrial automation products and add the products you need."}</p>
    <Button asChild><Link href="/products">{wishlist ? "Explore Products" : "Continue Shopping"}</Link></Button>
  </div>;
}

function Status() {
  const { loading, error, unavailable, retry } = useShopping();
  if (unavailable) return <p className={panel}>Use a customer account to shop.</p>;
  if (error) return <div className={panel} role="alert"><p>{error}</p><Button onClick={retry} className="mt-3">Try again</Button></div>;
  if (loading) return <div role="status" className="grid animate-pulse gap-4"><span className="sr-only">Loading shopping list</span><span className="h-36 rounded-xl bg-muted" /><span className="h-36 rounded-xl bg-muted" /></div>;
  return null;
}

export function CartPage() {
  const { state, busy, perform } = useShopping();
  if (!state) return <Status />;
  const cart = state.items.filter(row => row.list === "CART");
  const saved = state.items.filter(row => row.list === "SAVED");
  const selected = cart.filter(row => row.selected).map(row => row.productId);
  const all = cart.map(row => row.productId);
  return <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
    <div className="space-y-5">
      {cart.length ? <>
        <div className={panel + " flex flex-wrap items-center gap-2"}>
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => void perform({ type: "select", productIds: all, selected: selected.length !== all.length })}>
            {selected.length === all.length ? "Deselect all" : "Select all"}
          </Button>
          <span className="text-sm text-muted-foreground">{selected.length} selected</span>
          <Button variant="ghost" size="sm" disabled={busy || !selected.length} onClick={() => {
            if (window.confirm("Remove the selected products from your cart?")) void perform({ type: "remove", list: "CART", productIds: selected }, "Selected products removed");
          }}>Remove selected</Button>
          <Button variant="ghost" size="sm" disabled={busy || !selected.length} onClick={() => void perform({ type: "transfer", from: "CART", to: "WISHLIST", productIds: selected }, "Selected products moved to wishlist")}>Move selected to wishlist</Button>
        </div>
        <ul className="space-y-3">{cart.map(row => <ItemCard key={row.productId} row={row} checkbox={
          <input type="checkbox" className="mt-2" aria-label={"Select " + (row.product?.name ?? "unavailable product")} checked={row.selected} disabled={busy}
            onChange={event => void perform({ type: "select", productIds: [row.productId], selected: event.target.checked })} />
        } />)}</ul>
      </> : <Empty wishlist={false} />}
      <section className="scroll-mt-4 space-y-3" id="saved-for-later">
        <h2 className="text-xl font-bold">Saved for Later ({saved.length})</h2>
        {saved.length ? <ul className="space-y-3">{saved.map(row => <ItemCard key={row.productId} row={row} />)}</ul>
          : <p className="text-sm text-muted-foreground">Products saved from your cart appear here.</p>}
      </section>
    </div>
    {cart.length > 0 && <>
      <aside className={panel + " sticky top-4 hidden space-y-4 lg:block"}>
        <h2 className="font-bold">Price details</h2><PriceSummary summary={state.summary} /><CartCheckout />
      </aside>
      <aside className={panel + " sticky bottom-2 grid gap-3 shadow-lg lg:hidden"}>
        <details><summary className="cursor-pointer font-semibold">Price details · {rupees(state.summary.total)}</summary>
          <div className="mt-3"><PriceSummary summary={state.summary} /></div>
        </details>
        <CartCheckout />
      </aside>
    </>}
  </div>;
}

export function WishlistPage() {
  const { state, busy, perform } = useShopping();
  const [text, setText] = useState("");
  const [sort, setSort] = useState("recent");
  const [brand, setBrand] = useState("");
  const [availability, setAvailability] = useState("");
  const [checked, setChecked] = useState<string[]>([]);
  if (!state) return <Status />;
  const wishlist = state.items.filter(row => row.list === "WISHLIST");
  if (!wishlist.length) return <Empty wishlist />;
  const brands = [...new Map(wishlist.flatMap(({ product }) => product?.brand ? [[product.brand.id, product.brand.name] as const] : [])).entries()];
  const price = (row: ShoppingItem) => row.product?.price ? Number(row.product.price.final) : null;
  const visible = wishlist.filter(({ product }) => {
    const searchable = product ? [product.name, product.mpn, product.sku, product.brand?.name].join(" ") : "Unavailable product";
    return searchable.toLowerCase().includes(text.trim().toLowerCase()) && (!brand || brand === product?.brand?.id) &&
      (!availability || availability === (product?.availability ?? "unavailable"));
  }).sort((a, b) => {
    if (sort === "name") return (a.product?.name ?? "").localeCompare(b.product?.name ?? "");
    if (sort === "recent") return b.addedAt.localeCompare(a.addedAt);
    const first = price(a), second = price(b);
    if (first === null || second === null) return Number(first === null) - Number(second === null);
    return sort === "low" ? first - second : second - first;
  });
  const selected = visible.filter(row => checked.includes(row.productId));
  const eligible = selected.filter(row => !row.problem).map(row => row.productId);
  return <div className="space-y-5">
    <div className={panel + " flex flex-wrap gap-2"}>
      <input className={control} aria-label="Search your wishlist" placeholder="Search wishlist" value={text} onChange={event => setText(event.target.value)} />
      <select className={control} aria-label="Sort wishlist" value={sort} onChange={event => setSort(event.target.value)}>
        <option value="recent">Recently added</option><option value="low">Price: Low to High</option><option value="high">Price: High to Low</option><option value="name">Product name</option>
      </select>
      <select className={control} aria-label="Filter by brand" value={brand} onChange={event => setBrand(event.target.value)}>
        <option value="">All brands</option>{brands.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
      <select className={control} aria-label="Filter by availability" value={availability} onChange={event => setAvailability(event.target.value)}>
        <option value="">All availability</option>{stock.map(status => <option key={status} value={status}>{stockLabels[status]}</option>)}
        <option value="unavailable">No longer listed</option>
      </select>
      <Button size="sm" variant="secondary" disabled={busy || !eligible.length} onClick={() => void perform({ type: "transfer", from: "WISHLIST", to: "CART", keep: true, productIds: eligible }, "Selected products added to cart")}>Add selected to cart</Button>
      <Button size="sm" variant="ghost" disabled={busy || !selected.length} onClick={() => {
        if (window.confirm("Remove the selected products from your wishlist?")) void perform({ type: "remove", list: "WISHLIST", productIds: selected.map(row => row.productId) }, "Selected products removed");
      }}>Remove selected</Button>
    </div>
    {!visible.length && <p className={panel}>No products match these filters.</p>}
    <ul className="grid gap-3 md:grid-cols-2">{visible.map(row => <ItemCard row={row} key={row.productId} checkbox={
      <input type="checkbox" className="mt-2" aria-label={"Select " + (row.product?.name ?? "unavailable product")} checked={checked.includes(row.productId)}
        onChange={event => setChecked(previous => event.target.checked ? [...previous, row.productId] : previous.filter(id => id !== row.productId))} />
    } />)}</ul>
  </div>;
}

export function ShoppingHeader() {
  const dialog = useRef<HTMLDialogElement>(null);
  const { state, busy, perform } = useShopping();
  const recent = state?.items.filter(row => row.list === "CART").sort((a, b) => b.addedAt.localeCompare(a.addedAt)).slice(0, 5) ?? [];
  return <>
    <ShoppingLinks openCart={() => dialog.current?.showModal()} />
    <dialog ref={dialog} aria-labelledby="cart-drawer-title" className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-full max-w-md border-l bg-background p-5 text-foreground shadow-xl backdrop:bg-black/40 open:animate-in">
      <div className="flex items-center justify-between gap-2 border-b pb-4">
        <h2 id="cart-drawer-title" className="text-xl font-bold">Shopping cart</h2>
        <Button size="sm" variant="ghost" aria-label="Close cart" onClick={() => dialog.current?.close()}><X size={20} /></Button>
      </div>
      {!state ? <Status /> : recent.length ? <ul className="divide-y">{recent.map(row => <li className="flex gap-3 py-4" key={row.productId}>
        <ItemDetails row={row} /><div className="space-y-2 text-right"><p className="whitespace-nowrap text-sm">Qty {row.quantity}</p>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void perform({ type: "remove", list: "CART", productIds: [row.productId] }, "Product removed")}>Remove</Button>
        </div>
      </li>)}</ul> : <p className="py-5">Your cart is empty</p>}
      {state && <p className="my-4 flex justify-between border-t pt-3 font-semibold"><span>Selected subtotal incl. GST</span><span>{rupees(state.summary.total)}</span></p>}
      <div className="flex flex-wrap gap-2">
        <Button asChild><Link href="/cart" onClick={() => dialog.current?.close()}>View Cart</Link></Button>
        <Button variant="secondary" onClick={() => dialog.current?.close()}>Continue Shopping</Button>
      </div>
    </dialog>
  </>;
}
