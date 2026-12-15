import { requireSession } from "@/features/auth/server-session";
import { InvoiceSettings } from "@/features/invoices/settings";

export const metadata={title:"Invoice settings"};
export const dynamic="force-dynamic";
export default async function Page() {
  await requireSession("/admin/settings/invoice","super");
  return <section className="space-y-4 py-4">
    <h1 className="text-3xl font-bold">Invoice settings</h1>
    <InvoiceSettings/>
  </section>;
}
