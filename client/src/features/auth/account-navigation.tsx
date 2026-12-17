"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bookmark, Building2, ClipboardList, Heart, LayoutDashboard, LogOut, MapPin, ReceiptText, ShoppingCart, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";
import { SignOutButton } from "./account-menu";

const profile = { href: "/account", label: "My Profile", icon: UserRound };
const customerLinks = [
  profile,
  { href: "/account/orders", label: "My Orders", icon: ClipboardList },
  { href: "/account/invoices", label: "My Invoices", icon: ReceiptText },
  { href: "/account/addresses", label: "Saved Addresses", icon: MapPin },
  { href: "/account/billing", label: "Business Billing Profiles", icon: Building2 },
  { href: "/cart", label: "My Cart", icon: ShoppingCart },
  { href: "/wishlist", label: "My Wishlist", icon: Heart },
  { href: "/cart#saved-for-later", label: "Saved for Later", icon: Bookmark },
];
const staffLinks = [profile, { href: "/admin/dashboard", label: "Admin Dashboard", icon: LayoutDashboard }];
const item = "flex min-h-10 items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm font-medium hover:bg-muted hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

export function AccountNavigation({ staff }: { staff: boolean }) {
  const pathname = usePathname();
  return <nav aria-label="My account" className="self-start rounded-xl border border-border bg-background p-2 shadow-sm">
    <ul className="flex flex-wrap gap-1 lg:grid">
      {(staff ? staffLinks : customerLinks).map(({ href, label, icon: Icon }) => {
        const active = pathname === href || (href !== profile.href && pathname.startsWith(href + "/"));
        return <li key={href}>
          <Link href={href} aria-current={active ? "page" : undefined}
            className={cn(item, active && "bg-accent font-semibold text-accent-foreground")}>
            <Icon size={17} className="shrink-0" aria-hidden="true" />{label}
          </Link>
        </li>;
      })}
    </ul>
    <div className="mt-2 flex items-center gap-2 border-t border-border px-2.5 pt-2 text-muted-foreground">
      <LogOut size={17} className="shrink-0" aria-hidden="true" />
      <SignOutButton className="min-h-9 rounded-md text-left text-sm font-medium hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" />
    </div>
  </nav>;
}
