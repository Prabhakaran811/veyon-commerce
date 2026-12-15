import { requireSession } from "@/features/auth/server-session";
import { AdminBrands } from "@/features/brands/admin-brands";

export const metadata = { title: "Brands" };

export default async function Page() {
  await requireSession("/admin/brands", "super");
  return <AdminBrands />;
}
