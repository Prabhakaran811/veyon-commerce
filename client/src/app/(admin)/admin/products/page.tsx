import { requireSession } from "@/features/auth/server-session";
import { AdminProducts } from "@/features/products/admin-list";

export const metadata = { title: "Product management" };
export default async function Page() {
  await requireSession("/admin/products", "super");
  return <AdminProducts />;
}
