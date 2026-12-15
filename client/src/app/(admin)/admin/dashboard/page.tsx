import { requireSession } from "@/features/auth/server-session";
import { CatalogSummary } from "@/features/catalog/catalog-summary";
import { ShoppingMetrics } from "@/features/shopping/metrics";
import { OrderMetrics } from "@/features/orders/inventory";

export const metadata = { title: "Admin Dashboard" };

export default async function Page() {
  const user = await requireSession("/admin/dashboard", true);
  return (
    <section className="space-y-3 rounded-xl border border-border bg-background p-6 sm:p-9">
      <h1 className="text-3xl font-bold tracking-tight">Admin Dashboard</h1>
      <p>Signed in as {user.fullName}.</p>
      {user.role === "SUPER_ADMIN" && <><CatalogSummary /><ShoppingMetrics /><OrderMetrics /></>}
    </section>
  );
}
