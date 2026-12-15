import { AdminTaxonomy } from "@/features/catalog/admin-taxonomy";
import { requireSession } from "@/features/auth/server-session";

export const metadata = { title: "Subcategories" };

export default async function Page() {
  await requireSession("/admin/subcategories", "super");
  return <AdminTaxonomy kind="subcategories" />;
}
