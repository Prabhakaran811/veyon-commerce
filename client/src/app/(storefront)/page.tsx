import Link from "next/link";
import { ArrowRight, Boxes, Layers3, Shapes } from "lucide-react";
import { PageContainer } from "@/components/store-shell";
import { Button } from "@/components/ui/button";
import { BackendStatus } from "@/features/status/backend-status";
import { FeaturedBrands } from "@/features/brands/storefront";
import { HomeCategories, HomeProductSection } from "@/features/products/discovery";

const sections = [
  { href: "/products", label: "All products", icon: Boxes },
  { href: "/categories", label: "Categories", icon: Layers3 },
  { href: "/brands", label: "Shop by Brand", icon: Shapes },
];

export default function HomePage() {
  return (
    <>
      <section className="bg-navy text-white">
        <PageContainer className="py-16 sm:py-24">
          <h1 className="max-w-3xl text-4xl font-bold tracking-tight sm:text-6xl">VEYON Commerce</h1>
          <p className="mt-5 max-w-xl text-lg text-slate-200">Industrial automation, electrical, instrumentation and IIoT products.</p>
          <div className="mt-8">
            <Button asChild variant="secondary">
              <Link href="/products">Browse products <ArrowRight aria-hidden="true" size={17} /></Link>
            </Button>
          </div>
        </PageContainer>
      </section>
      <PageContainer className="space-y-8 py-8">
        <nav aria-label="Browse catalogue" className="grid gap-4 sm:grid-cols-3">
          {sections.map(({ href, label, icon: Icon }) => (
            <Link key={href} href={href} className="flex items-center gap-3 rounded-lg border border-border bg-background p-5 font-semibold hover:border-primary">
              <Icon aria-hidden="true" size={21} className="text-primary" /> {label}
              <ArrowRight aria-hidden="true" size={16} className="ml-auto" />
            </Link>
          ))}
        </nav>
        <HomeProductSection title="Featured Products" endpoint="featured" filter="featured=true" />
        <HomeProductSection title="New Arrivals" endpoint="new-arrivals" filter="newArrival=true&sort=newest" />
        <HomeProductSection title="Special Offers" endpoint="offers" filter="onOffer=true&sort=discount" />
        <HomeCategories />
        <FeaturedBrands home />
        {process.env.NODE_ENV === "development" && <BackendStatus />}
      </PageContainer>
    </>
  );
}
