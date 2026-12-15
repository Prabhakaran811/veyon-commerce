import { requireSession } from "@/features/auth/server-session";
import { ProductEditorPage } from "@/features/products/admin-editor";

export const metadata = { title: "Add product" };
export default async function Page() {
  await requireSession("/admin/products/new", "super");
  return <ProductEditorPage />;
}
