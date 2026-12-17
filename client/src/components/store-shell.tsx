import Link from "next/link";
import Image from "next/image";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { AccountMenu } from "@/features/auth/account-menu";
import { CategoryNav, StoreNavLink } from "@/features/catalog/category-nav";
import { HeaderProductSearch } from "@/features/products/discovery";
import { ShoppingProvider } from "@/features/shopping/provider";
import { ShoppingHeader } from "@/features/shopping/views";

export function PageContainer({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("mx-auto w-full max-w-7xl px-5 sm:px-8", className)}>{children}</div>;
}

export function StoreNavigation() {
  return (
    <nav aria-label="Storefront" className="border-t border-border/70 bg-muted/45">
      <PageContainer className="relative flex flex-wrap items-center gap-1.5 px-3 py-1.5 sm:gap-2 sm:px-8">
        <StoreNavLink section="products" />
        <CategoryNav />
        <StoreNavLink section="brands" />
      </PageContainer>
    </nav>
  );
}

export function StoreHeader() {
  return (
    <header className="relative z-20 border-b border-border bg-background">
      <PageContainer className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-3 py-3 sm:px-8 lg:flex-nowrap lg:gap-x-8">
        <Link href="/" className="flex shrink-0 items-center gap-2 text-sm font-bold tracking-tight sm:gap-3 sm:text-base">
          <span className="relative size-9 shrink-0 overflow-hidden sm:size-10">
            <Image src="/veyon-logo.png" alt="" width={580} height={430} unoptimized
              className="absolute top-1/2 left-1/2 h-auto w-[5rem] max-w-none -translate-x-1/2 -translate-y-1/2 sm:w-[5.625rem]" />
          </span>
          <span>VEYON Commerce</span>
        </Link>
        <HeaderProductSearch />
        <div className="flex items-center gap-1.5 sm:gap-3">
          <ShoppingHeader />
          <div className="border-l border-border pl-1.5 sm:pl-3"><AccountMenu /></div>
        </div>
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
