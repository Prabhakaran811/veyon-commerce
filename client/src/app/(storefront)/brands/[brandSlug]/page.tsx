import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ExternalLink } from "lucide-react";
import { PageContainer } from "@/components/store-shell";
import { BrandArtwork } from "@/features/brands/artwork";
import { ProductCatalogue } from "@/features/products/catalog";
import { brandSchema } from "@/features/brands/model";
import { ApiRequestError, getApiData } from "@/services/api";

const readBrand = cache(async (slug: string) => {
  try {
    return (await getApiData("/brands/" + encodeURIComponent(slug), brandSchema)).data;
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 404) notFound();
    throw error;
  }
});
type Props = { params: Promise<{ brandSlug: string }> };

export async function generateMetadata({ params }: Props) {
  const brand = await readBrand((await params).brandSlug);
  return { title: brand.metaTitle || brand.name, description: brand.metaDescription || brand.shortDescription || undefined };
}

export default async function Page({ params }: Props) {
  const brand = await readBrand((await params).brandSlug);
  return <PageContainer className="space-y-7 py-10">
    <nav aria-label="Breadcrumb" className="text-sm"><Link href="/brands" className="text-primary underline">Shop by Brand</Link> / {brand.name}</nav>
    <section className="space-y-4 rounded-xl border border-border bg-background p-5 sm:p-7">
      {brand.bannerUrl && <BrandArtwork url={brand.bannerUrl} banner />}
      <div className="flex items-center gap-4"><BrandArtwork url={brand.logoUrl} /><h1 className="text-3xl font-bold">{brand.name}</h1></div>
      {(brand.description || brand.shortDescription) && <p className="max-w-4xl whitespace-pre-line text-muted-foreground">{brand.description || brand.shortDescription}</p>}
      {brand.websiteUrl && /^https?:\/\//i.test(brand.websiteUrl) && <a href={brand.websiteUrl} rel="noopener noreferrer" target="_blank"
        className="inline-flex items-center gap-2 text-sm font-semibold text-primary underline">Official website <ExternalLink size={15} aria-hidden="true" /></a>}
    </section>
    <ProductCatalogue scope={{ brand: brand.slug }} emptyTitle="No products available for this brand yet." />
  </PageContainer>;
}
