import { requireSession } from "@/features/auth/server-session";
import { SpecificationTemplates } from "@/features/products/templates";

export const metadata = { title: "Specification templates" };
export default async function Page() {
  await requireSession("/admin/specification-templates", "super");
  return <SpecificationTemplates />;
}
