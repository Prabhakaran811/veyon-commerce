import { notFound } from "next/navigation";
import { z } from "zod";
import { requireSession } from "@/features/auth/server-session";
import { ProductEditorPage } from "@/features/products/admin-editor";

export const metadata = { title: "Edit product" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  await requireSession("/admin/products/" + id, "super");
  return <ProductEditorPage id={id} />;
}
