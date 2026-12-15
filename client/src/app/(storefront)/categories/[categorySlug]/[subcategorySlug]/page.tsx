import Link from "next/link";
import { notFound } from "next/navigation";
import { ProductCatalogue } from "@/features/products/catalog";
import { PageContainer } from "@/components/store-shell";
import { CategoryArtwork } from "@/features/catalog/public-categories";
import { readCategory } from "@/features/catalog/server-category";

type Props = { params: Promise<{ categorySlug: string; subcategorySlug: string }> };
async function readSubcategory(params: Props["params"]) {
  const { categorySlug, subcategorySlug } = await params;
  const category = await readCategory(categorySlug);
  const item = category.subcategories.find(candidate => candidate.slug === subcategorySlug);
  if (!item) notFound();
  return { category, item };
}

export async function generateMetadata({ params }: Props) {
  const { item } = await readSubcategory(params);
  return { title: item.metaTitle || item.name, description: item.metaDescription || item.shortDescription || undefined };
}

export default async function Page({ params }: Props) {
  const { category, item } = await readSubcategory(params);
  return (
    <PageContainer className="space-y-6 py-10">
      <nav aria-label="Breadcrumb" className="text-sm">
        <Link href="/categories" className="text-primary underline">Categories</Link> /
        <Link href={`/categories/${category.slug}`} className="mx-1 text-primary underline">{category.name}</Link> / {item.name}
      </nav>
      <div className="flex items-center gap-4"><CategoryArtwork url={item.imageUrl} /><h1 className="text-3xl font-bold">{item.name}</h1></div>
      <p className="whitespace-pre-line text-muted-foreground">{item.description || item.shortDescription}</p>
      <ProductCatalogue scope={{ category: category.slug, subcategory: item.slug }} emptyTitle="No products available in this subcategory yet." />
    </PageContainer>
  );
}
