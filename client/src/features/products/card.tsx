import Link from "next/link";
import { Package, Truck } from "lucide-react";
import { cn } from "@/lib/utils";
import { assetUrl, rupees, stockLabels, type Product } from "./model";
import { ProductShopping } from "@/features/shopping/actions";

export function ProductImage({ url, alt, className, eager }: { url?: string; alt?: string; className?: string; eager?: boolean }) {
  return <span className={cn("grid place-items-center overflow-hidden rounded-md bg-muted", className)}>
    {url
      // Images are streamed by the API and may be private to an active admin session.
      // eslint-disable-next-line @next/next/no-img-element
      ? <img src={assetUrl(url)} alt={alt ?? ""} loading={eager ? "eager" : "lazy"} className="size-full object-contain" />
      : <Package size={30} className="text-muted-foreground" aria-hidden="true" />}
  </span>;
}

export function ProductPrice({ product, expanded }: { product: Pick<Product, "rfqOnly" | "price">; expanded?: boolean }) {
  if (product.rfqOnly) return <span className="font-bold text-primary">Request for Quote</span>;
  const price = product.price;
  if (!price) return null;
  return <div className="space-y-0.5">
    <div className="flex flex-wrap items-baseline gap-x-2">
      <strong className="text-xl tracking-tight">{rupees(price.final)}</strong>
      {price.mrp && price.savings !== "0.00" && <del className="text-sm text-muted-foreground">{rupees(price.mrp)}</del>}
      {price.discount > 0 && <span className="rounded bg-accent px-1.5 text-xs font-bold text-accent-foreground">{price.discount}% OFF</span>}
    </div>
    {expanded && price.savings !== "0.00" && <p className="text-sm text-primary">You save {rupees(price.savings)}</p>}
    <p className="text-xs text-muted-foreground">Inclusive of all taxes</p>
    {expanded && <p className="text-xs text-muted-foreground">GST {price.gstRate}% · {rupees(price.gst)} included</p>}
  </div>;
}

export function Availability({ status }: { status: Product["availability"] }) {
  return <span className={cn("inline-block rounded-full px-2 py-1 text-xs font-semibold",
    status === "IN_STOCK" || status === "LIMITED_STOCK" ? "bg-accent text-accent-foreground" : "bg-muted text-muted-foreground")}>
    {stockLabels[status]}
  </span>;
}

export function ProductCard({ product, list = false }: { product: Product; list?: boolean }) {
  const image = product.images[0];
  const href = "/products/" + product.slug;
  const thumbnail = <Link href={href} tabIndex={-1} aria-hidden="true" prefetch={false}
    className={cn("grid size-16 shrink-0 place-items-center rounded-lg border border-border/70 bg-white", list && "sm:size-24")}>
    <ProductImage url={image?.url} alt="" className="relative size-full bg-white [&>img]:absolute [&>img]:inset-0 [&>img]:p-1" />
  </Link>;
  return <article className={cn("group flex h-full overflow-hidden rounded-xl border border-border bg-background shadow-sm transition hover:border-primary/40 hover:shadow-md focus-within:border-primary/50", list ? "flex-col sm:flex-row" : "flex-col")}>
    {list && <div className="hidden shrink-0 items-center border-r border-border bg-white p-4 sm:flex">{thumbnail}</div>}
    <div className="flex min-w-0 flex-1 flex-col gap-2.5 p-3 sm:p-4">
      <div className="flex w-full flex-wrap items-center justify-between gap-1">
        {product.brand && <p className="text-xs font-bold uppercase tracking-wide text-primary">{product.brand.name}</p>}
        <Availability status={product.availability} />
      </div>
      <div className="flex items-start gap-2.5">
        <div className={list ? "sm:hidden" : undefined}>{thumbnail}</div>
        <div className="min-w-0 space-y-1">
          <h3 className="font-bold leading-snug"><Link href={href} prefetch={false} className="hover:text-primary hover:underline">{product.name}</Link></h3>
          {product.mpn && <p className="break-words font-mono text-xs text-muted-foreground">MPN {product.mpn}</p>}
        </div>
      </div>
      {product.specifications.length > 0 && <ul className="line-clamp-3 text-xs text-muted-foreground">
        {product.specifications.slice(0, 3).map(item => <li key={item.id}>{item.name} · {item.value} {item.unit}</li>)}
      </ul>}
      {product.dispatch && <p className="flex items-start gap-1.5 text-xs text-muted-foreground"><Truck size={15} className="shrink-0" aria-hidden="true" />{product.dispatch}</p>}
      <div className="mt-auto grid gap-2 rounded-lg border border-border/70 bg-muted/40 p-2.5">
        <div className="grid min-h-10 content-center">
          {product.rfqOnly || product.price ? <ProductPrice product={product} /> : <p className="text-sm text-muted-foreground">Price unavailable</p>}
        </div>
        <ProductShopping product={product} card />
      </div>
    </div>
  </article>;
}
