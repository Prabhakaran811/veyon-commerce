import Link from "next/link";
import { Package, ArrowRight } from "lucide-react";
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
  return <article className={cn("flex h-full gap-4 rounded-xl border border-border bg-background p-4", list ? "flex-col sm:flex-row" : "flex-col")}>
    <Link href={"/products/" + product.slug} tabIndex={-1} aria-hidden="true" prefetch={false} className={list ? "sm:w-40 sm:shrink-0" : ""}>
      <ProductImage url={image?.url} alt="" className="aspect-[4/3] w-full" />
    </Link>
    <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
      {(product.newArrival || product.featured || product.bestSeller) && <span className="rounded bg-accent px-2 py-1 text-xs font-semibold text-accent-foreground">
        {product.newArrival ? "New Arrival" : product.featured ? "Featured" : "Best Seller"}
      </span>}
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{product.brand?.name}</p>
      <h3 className="font-semibold"><Link href={"/products/" + product.slug} prefetch={false} className="hover:text-primary">{product.name}</Link></h3>
      {product.mpn && <p className="break-all font-mono text-xs text-muted-foreground">MPN {product.mpn}</p>}
      {product.specifications.length > 0 && <ul className="line-clamp-3 text-xs text-muted-foreground">
        {product.specifications.slice(0, 3).map(item => <li key={item.id}>{item.name} · {item.value} {item.unit}</li>)}
      </ul>}
      <Availability status={product.availability} />
      {product.dispatch && <p className="text-xs text-muted-foreground">{product.dispatch}</p>}
      <div className="mt-auto space-y-2 pt-1"><ProductPrice product={product} />
        <ProductShopping product={product} />
        <Link href={"/products/" + product.slug} prefetch={false} className="inline-flex items-center gap-1 text-sm font-semibold text-primary">
          View Details <ArrowRight size={15} aria-hidden="true" />
        </Link>
      </div>
    </div>
  </article>;
}
