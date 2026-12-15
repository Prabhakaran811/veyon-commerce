import Link from "next/link";
import { ProductCatalogue } from "@/features/products/catalog";
import { PageContainer } from "@/components/store-shell";
import { CategoryArtwork, SubcategoryGrid } from "@/features/catalog/public-categories";
import { readCategory } from "@/features/catalog/server-category";

type Props = { params: Promise<{ categorySlug: string }> };
export async function generateMetadata({ params }: Props) {
  const item = await readCategory((await params).categorySlug);
  return { title: item.metaTitle || item.name, description: item.metaDescription || item.shortDescription || undefined };
}

export default async function Page({ params }: Props) {
  const category = await readCategory((await params).categorySlug);
  return (
    <PageContainer className="space-y-6 py-10">
      <nav aria-label="Breadcrumb"><Link href="/categories" className="text-sm text-primary underline">Categories</Link> / {category.name}</nav>
      <div className="flex items-center gap-4"><CategoryArtwork url={category.imageUrl} /><h1 className="text-3xl font-bold">{category.name}</h1></div>
      <p className="whitespace-pre-line text-muted-foreground">{category.description || category.shortDescription}</p>
      <SubcategoryGrid category={category} />
      <ProductCatalogue scope={{ category: category.slug }} emptyTitle="No products available in this category yet." />
    </PageContainer>
  );
}
