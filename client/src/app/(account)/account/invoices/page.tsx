import { redirect } from "next/navigation";
import { isStaff } from "@/features/auth/session";
import { requireSession } from "@/features/auth/server-session";
import { InvoiceRegister } from "@/features/invoices/views";

export const metadata={title:"My invoices"};
export const dynamic="force-dynamic";
export default async function Page() {
  const user=await requireSession("/account/invoices");
  if(isStaff(user.role))redirect("/admin/invoices");
  return <section className="space-y-4 py-4">
    <h1 className="text-3xl font-bold">My invoices</h1>
    <InvoiceRegister owner={user.id}/>
  </section>;
}
