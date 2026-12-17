import type { ReactNode } from "react";
import { PageContainer, StoreShell } from "@/components/store-shell";
import { AccountNavigation } from "@/features/auth/account-navigation";
import { isStaff } from "@/features/auth/session";
import { requireSession } from "@/features/auth/server-session";

export const dynamic = "force-dynamic";

export default async function AccountLayout({ children }: { children: ReactNode }) {
  const user = await requireSession("/account");
  return <StoreShell><PageContainer className="grid gap-4 py-5 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-5">
    <AccountNavigation staff={isStaff(user.role)} />
    <div className="min-w-0">{children}</div>
  </PageContainer></StoreShell>;
}
