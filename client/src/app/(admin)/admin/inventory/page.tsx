import { requireSession } from "@/features/auth/server-session";
import { InventoryPage } from "@/features/orders/inventory";

export const metadata = { title: "Inventory Management" };

export default async function Page() {
  await requireSession("/admin/inventory", "super");
  return <section className="space-y-5"><h1 className="text-3xl font-bold">Inventory Management</h1><InventoryPage /></section>;
}
