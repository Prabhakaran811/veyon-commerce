import { requireSession } from "@/features/auth/server-session";
import { OrderDetails } from "@/features/orders/views";

import { redirect } from "next/navigation";
import { isStaff } from "@/features/auth/session";

export const metadata = { title: "Order Details" };
export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{orderNumber:string}> }) {
  const user = await requireSession("/account/orders");
  if (isStaff(user.role)) redirect("/admin/dashboard");
  const { orderNumber } = await params;
  return <section className="space-y-4 py-4">
    <h1 className="text-3xl font-bold">Order Details</h1>
    <OrderDetails owner={user.id} number={orderNumber} />
  </section>;
}
