import { requireSession } from "@/features/auth/server-session";
import { InvoiceRegister } from "@/features/invoices/views";

export const metadata={title:"Billing and invoices"};
export const dynamic="force-dynamic";
export default async function Page() {
  const user=await requireSession("/admin/invoices","super");
  return <section className="space-y-4 py-4">
    <h1 className="text-3xl font-bold">Billing and invoices</h1>
    <InvoiceRegister owner={user.id} admin/>
  </section>;
}
