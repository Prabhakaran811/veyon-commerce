import { PageContainer } from "@/components/store-shell";
import { ProductCatalogue } from "@/features/products/catalog";
import Link from "next/link";
import { ChevronRight } from "lucide-react";

export const metadata = { title: "All products" };

export default function Page() {
  return <PageContainer className="space-y-3 pt-3 pb-6 sm:pt-4">
    <div className="space-y-1">
      <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm text-muted-foreground">
        <Link href="/" className="hover:text-primary hover:underline">Home</Link><ChevronRight size={15} aria-hidden="true" />
        <span aria-current="page">Products</span>
      </nav>
      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">All products</h1>
    </div>
    <ProductCatalogue />
  </PageContainer>;
}
