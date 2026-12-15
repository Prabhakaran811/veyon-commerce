import { requireSession } from "@/features/auth/server-session";
import { CodPayments } from "@/features/orders/operations";

export const metadata = { title: "COD Collections" };
export default async function Page() {
  await requireSession("/admin/payments/collections", "super");
  return <section className="space-y-5"><h1 className="text-3xl font-bold">COD Collections</h1><CodPayments tab="collections" /></section>;
}
