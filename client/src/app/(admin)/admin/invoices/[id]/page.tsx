import Link from "next/link";
import { requireSession } from "@/features/auth/server-session";
import { InvoiceDetails } from "@/features/invoices/views";

export const metadata={title:"Invoice details"};
export const dynamic="force-dynamic";
export default async function Page({params}:{params:Promise<{id:string}>}) {
  await requireSession("/admin/invoices","super");
  const {id}=await params;
  return <section className="space-y-4 py-4">
    <Link href="/admin/invoices" className="text-sm text-primary underline">All invoices</Link>
    <h1 className="text-3xl font-bold">Invoice details</h1>
    <InvoiceDetails id={id}/>
  </section>;
}
