import { cache } from "react";
import { notFound } from "next/navigation";
import { PageContainer } from "@/components/store-shell";
import { ProductDetails } from "@/features/products/details";
import { detailSchema } from "@/features/products/model";
import { ApiRequestError, getApiData } from "@/services/api";

const read = cache(async (slug: string) => {
  try { return (await getApiData("/products/" + encodeURIComponent(slug), detailSchema)).data; }
  catch (error) { if (error instanceof ApiRequestError && error.status === 404) notFound(); throw error; }
});
type Props = { params: Promise<{ productSlug: string }> };
export async function generateMetadata({ params }: Props) {
  const item = await read((await params).productSlug);
  return { title: item.metaTitle || item.name, description: item.metaDescription || item.shortDescription || undefined };
}
export default async function Page({ params }: Props) {
  const product = await read((await params).productSlug);
  return <PageContainer className="py-10"><ProductDetails initial={product} /></PageContainer>;
}
