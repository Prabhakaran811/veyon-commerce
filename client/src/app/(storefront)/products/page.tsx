import { PageContainer } from "@/components/store-shell";
import { ProductCatalogue } from "@/features/products/catalog";
import Link from "next/link";

export const metadata = { title: "All products" };

export default function Page() {
  return <PageContainer className="space-y-5 py-10">
    <nav aria-label="Breadcrumb" className="text-sm"><Link href="/" className="text-primary underline">Home</Link> / Products</nav>
    <h1 className="text-3xl font-bold">All products</h1>
    <ProductCatalogue />
  </PageContainer>;
}
