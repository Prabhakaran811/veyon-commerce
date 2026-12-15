import { requireSession } from "@/features/auth/server-session";
import { CodPayments } from "@/features/orders/operations";

export const metadata = { title: "COD Settlements" };
export default async function Page() {
  await requireSession("/admin/payments/settlements", "super");
  return <section className="space-y-5"><h1 className="text-3xl font-bold">COD Settlements</h1><CodPayments tab="settlements" /></section>;
}
