import { redirect } from "next/navigation";
import { isStaff } from "@/features/auth/session";
import { requireSession } from "@/features/auth/server-session";
import { BillingPage } from "@/features/customer-account/views";

export const metadata = { title: "Business Billing Profiles" };

export default async function Page() {
  const customer = await requireSession("/account/billing");
  if (isStaff(customer.role)) redirect("/account");
  return <section className="space-y-4">
    <h1 className="text-3xl font-bold tracking-tight">Business Billing Profiles</h1>
    <BillingPage owner={customer.id} />
  </section>;
}
