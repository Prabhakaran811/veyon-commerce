import { redirect } from "next/navigation";
import { isStaff } from "@/features/auth/session";
import { requireSession } from "@/features/auth/server-session";
import { BillingPage } from "@/features/customer-account/views";

export const metadata = { title: "Business Billing Profiles" };

export default async function Page() {
  const customer = await requireSession("/account/billing");
  if (isStaff(customer.role)) redirect("/account");
  return <BillingPage owner={customer.id} />;
}
