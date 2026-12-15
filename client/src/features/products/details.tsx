"use client";

import { useId, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Download, Expand } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/page-state";
import { Modal } from "@/features/catalog/admin-editor";
import { getApiData } from "@/services/api";
import { ProductImage, ProductPrice, Availability, ProductCard } from "./card";
import { ProductShopping } from "@/features/shopping/actions";
import { BuyNow } from "@/features/checkout/entry";
import { DeliveryAvailability } from "@/features/checkout/serviceability";
import { assetUrl, cardsPage, detailSchema, productKey, type ProductDetail } from "./model";

function Gallery({ images }: { images: ProductDetail["images"] }) {
  const [selected, setSelected] = useState(0);
  const [zoom, setZoom] = useState(false);
  const [full, setFull] = useState(false);
  const start = useRef(0);
  const index = Math.min(selected, Math.max(0, images.length - 1));
  const image = images[index];
  function move(step: number) {
    if (images.length > 0) setSelected((index + step + images.length) % images.length);
    setZoom(false);
  }
  return <div className="space-y-3">
    <div className="relative overflow-hidden rounded-xl border border-border bg-background"
      onTouchStart={event => { start.current = event.changedTouches[0].clientX; }}
      onTouchEnd={event => {
        const change = event.changedTouches[0].clientX - start.current;
        if (Math.abs(change) > 45) move(change < 0 ? 1 : -1);
      }}>
      <button type="button" className={`block w-full ${zoom ? "cursor-zoom-out" : "cursor-zoom-in"}`} disabled={!image}
        aria-label={zoom ? "Zoom out product image" : "Zoom in product image"} onClick={() => setZoom(!zoom)}>
        <ProductImage url={image?.url} alt={image?.alt} eager className={`aspect-[4/3] w-full ${zoom ? "scale-150" : ""}`} />
      </button>
      {image && <Button variant="secondary" aria-label="Full-screen image" className="absolute right-3 top-3" onClick={() => setFull(true)}><Expand size={16} /></Button>}
      {images.length > 1 && <div className="absolute inset-x-3 bottom-3 flex justify-between">
        <Button variant="secondary" aria-label="Previous image" onClick={() => move(-1)}><ChevronLeft size={18} /></Button>
        <Button variant="secondary" aria-label="Next image" onClick={() => move(1)}><ChevronRight size={18} /></Button>
      </div>}
    </div>
    {images.length > 1 && <div className="flex gap-2 overflow-x-auto pb-1" aria-label="Image thumbnails">
      {images.map((item, i) => <button key={item.id} type="button" aria-label={`View image ${i + 1}`} aria-pressed={i === index}
        onClick={() => { setSelected(i); setZoom(false); }} className="shrink-0 rounded-md border border-border p-1 aria-pressed:border-primary">
        <ProductImage url={item.url} alt="" className="size-14" />
      </button>)}
    </div>}
    {full && <Modal title="Product image" className="w-[95vw] max-w-none" close={() => setFull(false)}>
      <ProductImage url={image?.url} alt={image?.alt} eager className="aspect-[4/3] max-h-[70vh] w-full" />
      <div className="mt-3 flex gap-2">
        {images.length > 1 && <><Button variant="secondary" onClick={() => move(-1)}>Previous</Button><Button variant="secondary" onClick={() => move(1)}>Next</Button></>}
        <Button variant="secondary" onClick={() => setFull(false)}>Close</Button>
      </div>
    </Modal>}
  </div>;
}

const tabs = ["Overview", "Technical Specifications", "Datasheets and Documents", "Shipping and Warranty"];
function DetailsTabs({ product }: { product: ProductDetail }) {
  const [tab, setTab] = useState(0);
  const prefix = useId();
  const groups = new Map<string, ProductDetail["specifications"]>();
  for (const spec of product.specifications) groups.set(spec.group, [...(groups.get(spec.group) ?? []), spec]);
  const logistics = [
    ["Weight", product.weight && [product.weight, product.weightUnit].filter(Boolean).join(" ")],
    ["Package weight", product.packageWeight && [product.packageWeight, product.weightUnit].filter(Boolean).join(" ")],
    ["Length", product.length && [product.length, product.dimensionUnit].filter(Boolean).join(" ")],
    ["Width", product.width && [product.width, product.dimensionUnit].filter(Boolean).join(" ")],
    ["Height", product.height && [product.height, product.dimensionUnit].filter(Boolean).join(" ")],
    ["Warranty", [product.warrantyDuration, product.warrantyType, product.warrantyDescription].filter(Boolean).join(" · ")],
    ["Package contents", product.packageContents],
    ["Returns", product.returnPolicy || (product.returnEligible ? "Eligible for return" : "Contact VEYON for return information")],
  ];
  return <section className="rounded-xl border border-border bg-background p-4 sm:p-6">
    <div role="tablist" aria-label="Product information" className="flex flex-wrap gap-2 border-b border-border pb-3">
      {tabs.map((label, index) => <button role="tab" type="button" key={label} id={prefix + index} aria-selected={tab === index}
        aria-controls={prefix + "-content"} tabIndex={tab === index ? 0 : -1} onClick={() => setTab(index)}
        onKeyDown={event => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 :
            (index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
          setTab(next); document.getElementById(prefix + next)?.focus();
        }} className="rounded-md px-3 py-2 text-sm font-semibold hover:bg-muted aria-selected:bg-navy aria-selected:text-white">{label}</button>)}
    </div>
    <div role="tabpanel" id={prefix + "-content"} aria-labelledby={prefix + tab} className="space-y-4 py-4">
      {tab === 0 && (product.description
        ? <div className="space-y-3 break-words text-sm leading-relaxed [&_a]:text-primary [&_a]:underline [&_li]:ml-5 [&_ol]:list-decimal [&_ul]:list-disc"
            dangerouslySetInnerHTML={{ __html: product.description }} />
        : <p>{product.shortDescription || "No additional overview is available."}</p>)}
      {tab === 1 && (groups.size ? [...groups].map(([group, items]) => <div key={group} className="overflow-x-auto rounded-md border border-border">
        <table className="w-full text-left text-sm"><caption className="bg-muted px-4 py-2 text-left font-semibold">{group}</caption>
          <tbody className="divide-y divide-border">{items.map(item => <tr key={item.id}>
            <th scope="row" className="px-4 py-2 font-medium">{item.name}</th><td className="px-4 py-2">{item.value} {item.unit}</td>
          </tr>)}</tbody></table></div>) : <p>No technical specifications are available.</p>)}
      {tab === 2 && (product.documents.length ? <ul className="divide-y divide-border">
        {product.documents.map(document => <li key={document.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
          <div><p className="font-semibold">{document.title}</p><p className="text-xs text-muted-foreground">{document.type.replaceAll("_", " ").toLowerCase()} · {Math.ceil(document.size / 1024)} KB</p></div>
          <div className="flex gap-2"><Button asChild variant="secondary"><a target="_blank" rel="noopener noreferrer" href={assetUrl(document.url)}>View PDF</a></Button>
            <Button asChild variant="secondary"><a href={assetUrl(document.url + "&download=1")}><Download size={16} />Download</a></Button></div>
        </li>)}
      </ul> : <p>No documents are available.</p>)}
      {tab === 3 && <dl className="grid gap-3 sm:grid-cols-2">
        {logistics.filter(([, value]) => value).map(([label, value]) => <div key={label} className="rounded border border-border p-3">
          <dt className="text-sm font-semibold">{label}</dt><dd className="whitespace-pre-line text-sm text-muted-foreground">{value}</dd>
        </div>)}
      </dl>}
    </div>
  </section>;
}

export function ProductDetails({ initial }: { initial: ProductDetail }) {
  const detail = useQuery({
    queryKey: [...productKey, "detail", initial.slug], initialData: initial, staleTime: 0, refetchInterval: 15000,
    queryFn: async ({ signal }) => (await getApiData("/products/" + initial.slug, detailSchema, signal)).data,
  });
  const product = detail.data;
  const related = useQuery({
    queryKey: [...productKey, "related", product.slug],
    queryFn: async ({ signal }) => (await getApiData("/products/" + product.slug + "/related", cardsPage, signal)).data,
    refetchInterval: 15000, staleTime: 0,
  });
  if (detail.isError) return <ErrorState retry={() => void detail.refetch()} />;
  const basics = [["MPN", product.mpn], ["SKU", product.sku], ["Model", product.model], ["Series", product.series],
    ["Origin", product.country], ["HSN", product.hsn], ["Warranty", product.warrantyDuration]];
  return <div className="space-y-7">
    <nav aria-label="Breadcrumb" className="text-sm">
      <Link href="/products" className="text-primary underline">Products</Link> /{" "}
      {product.subcategory && <><Link href={"/categories/" + product.subcategory.category.slug} className="text-primary underline">{product.subcategory.category.name}</Link> /{" "}
        <Link href={`/categories/${product.subcategory.category.slug}/${product.subcategory.slug}`} className="text-primary underline">{product.subcategory.name}</Link> /{" "}</>}
      {product.name}
    </nav>
    <div className="grid gap-5 lg:grid-cols-2">
      <Gallery images={product.images} />
      <section className="space-y-4 rounded-xl border border-border bg-background p-5 sm:p-7">
        {product.brand && <Link href={"/brands/" + product.brand.slug} className="text-sm font-semibold text-primary underline">{product.brand.name}</Link>}
        <h1 className="text-3xl font-bold tracking-tight">{product.name}</h1>
        <p className="text-sm text-muted-foreground">{product.condition === "NEW" ? "New" : "Refurbished"}</p>
        <p className="text-sm">{product.shortDescription}</p>
        <ProductPrice product={product} expanded />
        <ProductShopping product={product} />
        <BuyNow product={product} />
        <Availability status={product.availability} />
        <p className="text-sm">Minimum order {product.minOrder} {product.unit.toLowerCase()}{product.minOrder === 1 ? "" : "s"}</p>
        {product.dispatch && <p className="text-sm">{product.dispatch}</p>}
        <DeliveryAvailability />
        <dl className="grid grid-cols-2 gap-3 border-t border-border pt-3 sm:grid-cols-3">
          {basics.filter(([, value]) => value).map(([label, value]) => <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="break-words text-sm font-medium">{value}</dd></div>)}
        </dl>
      </section>
    </div>
    <DetailsTabs product={product} />
    {related.data && related.data.items.length > 0 && <section className="space-y-4">
      <h2 className="text-2xl font-bold">Related products</h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{related.data.items.map(item => <ProductCard key={item.id} product={item} />)}</div>
    </section>}
  </div>;
}
