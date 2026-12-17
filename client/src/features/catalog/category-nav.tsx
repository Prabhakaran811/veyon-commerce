"use client";

import Link from "next/link";
import { ArrowUpRight, ChevronDown, LayoutGrid, Package, Tags } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { usePublicCategories } from "./catalog-client";

const itemStyle = "inline-flex min-h-10 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-foreground transition-colors hover:bg-background hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:gap-2 sm:px-3 sm:text-sm";
const activeStyle = "bg-accent text-accent-foreground";
const links = { products: { label: "All products", icon: Package }, brands: { label: "Shop by Brand", icon: Tags } };

export function StoreNavLink({ section }: { section: keyof typeof links }) {
  const pathname = usePathname();
  const href = "/" + section;
  const active = pathname === href || pathname.startsWith(href + "/");
  const { label, icon: Icon } = links[section];
  return <Link href={href} aria-current={pathname === href ? "page" : undefined} className={cn(itemStyle, active && activeStyle)}>
    <Icon size={16} aria-hidden="true" />{label}
  </Link>;
}

export function CategoryNav() {
  const { data } = usePublicCategories();
  const pathname = usePathname();
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const dismiss = (event: PointerEvent) => {
      if (menu.current?.open && event.target instanceof Node && !menu.current.contains(event.target)) menu.current.open = false;
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, []);
  const close = () => { if (menu.current) menu.current.open = false; };
  return (
    <details ref={menu} className="group sm:relative" onKeyDown={event => {
      if (event.key !== "Escape" || !menu.current?.open) return;
      event.stopPropagation();
      close();
      menu.current.querySelector("summary")?.focus();
    }}>
      <summary className={cn(itemStyle, "cursor-pointer list-none group-open:bg-background [&::-webkit-details-marker]:hidden", pathname.startsWith("/categories") && activeStyle)}>
        <LayoutGrid size={16} aria-hidden="true" />Categories
        <ChevronDown size={14} className="transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="absolute inset-x-3 top-full z-20 mt-1 grid max-h-80 gap-1 overflow-auto rounded-xl border border-border bg-background p-2 text-sm shadow-lg sm:right-auto sm:left-0 sm:w-72">
        <Link className="flex items-center justify-between gap-3 rounded-lg bg-muted px-3 py-2 font-semibold text-primary hover:underline" onClick={close} href="/categories">
          All categories<ArrowUpRight size={16} aria-hidden="true" />
        </Link>
        {data?.items.map(category => <Link className="rounded-lg px-3 py-2 hover:bg-muted hover:text-primary" onClick={close} key={category.id} href={`/categories/${category.slug}`}>{category.name}</Link>)}
      </div>
    </details>
  );
}
