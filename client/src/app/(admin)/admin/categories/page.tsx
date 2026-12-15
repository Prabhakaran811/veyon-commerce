import { AdminTaxonomy } from "@/features/catalog/admin-taxonomy";
import { requireSession } from "@/features/auth/server-session";

export const metadata = { title: "Categories" };

export default async function Page() {
  await requireSession("/admin/categories", "super");
  return <AdminTaxonomy kind="categories" />;
}
