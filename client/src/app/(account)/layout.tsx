import type { ReactNode } from "react";
import { PageContainer, StoreShell } from "@/components/store-shell";
import { SignOutButton } from "@/features/auth/account-menu";
import { isStaff } from "@/features/auth/session";
import { requireSession } from "@/features/auth/server-session";
import Link from "next/link";

export const dynamic = "force-dynamic";

export default async function AccountLayout({ children }: { children: ReactNode }) {
  const user = await requireSession("/account");
  const links = isStaff(user.role) ? [["/account", "My Profile"], ["/admin/dashboard", "Admin Dashboard"]] : [
    ["/account", "My Profile"], ["/account/orders", "My Orders"], ["/account/addresses", "Saved Addresses"], ["/account/billing", "Business Billing Profiles"],
    ["/cart", "My Cart"], ["/wishlist", "My Wishlist"], ["/cart#saved-for-later", "Saved for Later"],
  ];
  return <StoreShell><PageContainer className="space-y-6 py-8">
    <nav aria-label="My account" className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border bg-background px-4 py-3 text-sm font-semibold">
      {links.map(([href, label]) => <Link key={href} href={href} className="rounded py-1 hover:text-primary">{label}</Link>)}
      <SignOutButton className="rounded py-1 text-left hover:text-primary" />
    </nav>
    {children}
  </PageContainer></StoreShell>;
}
