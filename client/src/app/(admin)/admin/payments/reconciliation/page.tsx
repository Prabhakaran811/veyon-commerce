import { requireSession } from "@/features/auth/server-session";
import { CodPayments } from "@/features/orders/operations";

export const metadata = { title: "Payment Reconciliation" };
export default async function Page() {
  await requireSession("/admin/payments/reconciliation", "super");
  return <section className="space-y-5"><h1 className="text-3xl font-bold">Payment Reconciliation</h1><CodPayments tab="reconciliation" /></section>;
}
