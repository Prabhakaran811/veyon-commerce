import { notFound } from "next/navigation";
import { z } from "zod";
import { AdminCategoryDetails } from "@/features/catalog/admin-taxonomy";
import { requireSession } from "@/features/auth/server-session";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  await requireSession("/admin/categories/" + id, "super");
  return <AdminCategoryDetails id={id} />;
}
