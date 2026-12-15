import { requireSession } from "@/features/auth/server-session";
import { OrdersList } from "@/features/orders/views";

import { redirect } from "next/navigation";
import { isStaff } from "@/features/auth/session";

export const metadata = { title: "My Orders" };
export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await requireSession("/account/orders");
  if (isStaff(user.role)) redirect("/admin/dashboard");
  
  return <section className="space-y-4 py-4">
    <h1 className="text-3xl font-bold">My Orders</h1>
    <OrdersList owner={user.id}  />
  </section>;
}
