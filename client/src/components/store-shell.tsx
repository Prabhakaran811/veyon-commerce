import Link from "next/link";
import { CircuitBoard } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { AccountMenu } from "@/features/auth/account-menu";
import { CategoryNav } from "@/features/catalog/category-nav";
import { HeaderProductSearch } from "@/features/products/discovery";
import { ShoppingProvider } from "@/features/shopping/provider";
import { ShoppingHeader } from "@/features/shopping/views";

export function PageContainer({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("mx-auto w-full max-w-7xl px-5 sm:px-8", className)}>{children}</div>;
}

const storeLinks = [
  { href: "/products", label: "All products" },
  { href: "/categories", label: "Categories" },
  { href: "/brands", label: "Shop by Brand" },
];

export function StoreNavigation() {
  return (
    <nav aria-label="Storefront" className="border-t border-border">
      <PageContainer className="flex flex-wrap items-center gap-x-7 gap-y-2 py-3 text-sm font-semibold">
        {storeLinks.map(({ href, label }) => href === "/categories" ? <CategoryNav key={href} /> : (
          <Link key={href} href={href} className="py-1 hover:text-primary">{label}</Link>
        ))}
      </PageContainer>
    </nav>
  );
}

export function StoreHeader() {
  return (
    <header className="border-b border-border bg-background">
      <div className="bg-navy text-white">
        <PageContainer className="py-2 text-xs font-medium tracking-wide">VEYON Automation &amp; IIoT</PageContainer>
      </div>
      <PageContainer className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-4">
        <Link href="/" className="flex items-center gap-3 font-bold tracking-tight">
          <span className="rounded-md bg-primary p-2 text-primary-foreground"><CircuitBoard aria-hidden="true" size={22} /></span>
          <span>VEYON Commerce</span>
        </Link>
        <HeaderProductSearch />
        <ShoppingHeader />
        <AccountMenu />
      </PageContainer>
      <StoreNavigation />
    </header>
  );
}

export function StoreFooter() {
  return (
    <footer className="border-t border-border bg-background">
      <PageContainer className="flex flex-wrap justify-between gap-3 py-6 text-sm text-muted-foreground">
        <span className="font-semibold text-foreground">VEYON Commerce</span>
        <span>VEYON Automation &amp; IIoT</span>
      </PageContainer>
    </footer>
  );
}

export function StoreShell({ children }: { children: ReactNode }) {
  return <ShoppingProvider><StoreHeader /><main id="main" className="flex-1">{children}</main><StoreFooter /></ShoppingProvider>;
}
