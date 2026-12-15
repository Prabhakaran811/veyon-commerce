import type { ReactNode } from "react";
import { StoreShell } from "@/components/store-shell";
import { requireSession } from "@/features/auth/server-session";
import { AdminShell } from "@/features/catalog/admin-shell";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const session = await requireSession("/admin/dashboard", true);
  return <StoreShell><AdminShell catalogue={session.role === "SUPER_ADMIN"}>{children}</AdminShell></StoreShell>;
}
