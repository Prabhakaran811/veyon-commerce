import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { PageContainer } from "@/components/store-shell";
import { Button } from "@/components/ui/button";
import { BackendStatus } from "@/features/status/backend-status";
import { FeaturedBrands } from "@/features/brands/storefront";
import { HomeCategories, HomeHeroProduct, HomeProductSection } from "@/features/products/discovery";

export default function HomePage() {
  return (
    <>
      <section className="bg-navy bg-[radial-gradient(ellipse_at_top_right,#125563,transparent_70%)] text-white">
        <PageContainer className="grid items-center gap-6 py-8 sm:py-10 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:gap-10 lg:py-12">
          <div className="space-y-4">
            <h1 className="max-w-xl text-4xl leading-tight font-bold tracking-tight sm:text-5xl">Industrial automation and electrical products</h1>
            <p className="max-w-lg text-sm leading-relaxed text-slate-200 sm:text-base">Shop controls, instrumentation, and IIoT equipment by part number, category, or brand.</p>
            <div><Button asChild variant="secondary">
              <Link href="/products">Browse all products <ArrowRight aria-hidden="true" size={17} /></Link>
            </Button></div>
          </div>
          <HomeHeroProduct />
        </PageContainer>
      </section>
      <PageContainer className="space-y-7 py-4 sm:py-6">
        <HomeCategories />
        <HomeProductSection title="Featured Products" endpoint="featured" filter="featured=true" />
        <HomeProductSection title="New Arrivals" endpoint="new-arrivals" filter="newArrival=true&sort=newest" />
        <HomeProductSection title="Special Offers" endpoint="offers" filter="onOffer=true&sort=discount" />
        <FeaturedBrands home />
        {process.env.NODE_ENV === "development" && <BackendStatus />}
      </PageContainer>
    </>
  );
}
