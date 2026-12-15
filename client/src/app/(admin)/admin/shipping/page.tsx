import Link from "next/link";
import { requireSession } from "@/features/auth/server-session";
import { OrdersList } from "@/features/orders/views";

export const metadata = {title:"Shipping and tracking"};
export const dynamic = "force-dynamic";

export default async function Page() {
  const user=await requireSession("/admin/shipping","super");
  return <section className="space-y-4 py-4">
    <h1 className="text-3xl font-bold">Shipping and tracking</h1>
    <nav className="flex flex-wrap gap-4 text-sm font-semibold text-primary">
      <Link href="/admin/orders">All orders</Link>
      <Link href="/admin/commerce-settings">Shipping zones and methods</Link>
    </nav>
    <OrdersList owner={user.id} admin shipments/>
  </section>;
}
