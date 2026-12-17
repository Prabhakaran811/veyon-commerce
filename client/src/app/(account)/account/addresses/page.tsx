import { redirect } from "next/navigation";
import { isStaff } from "@/features/auth/session";
import { requireSession } from "@/features/auth/server-session";
import { AddressesPage } from "@/features/customer-account/views";

export const metadata = { title: "Your Addresses" };

export default async function Page() {
  const customer = await requireSession("/account/addresses");
  if (isStaff(customer.role)) redirect("/account");
  return <AddressesPage owner={customer.id} />;
}
