import { redirect } from "next/navigation";
import { requireSession } from "@/features/auth/server-session";
import { isStaff } from "@/features/auth/session";
import { OrderTracking } from "@/features/orders/views";

export const metadata = { title: "Track Order" };
export const dynamic = "force-dynamic";

export default async function Page({params}:{params:Promise<{orderNumber:string}>}) {
  const {orderNumber}=await params;
  const user=await requireSession("/account/orders/"+encodeURIComponent(orderNumber)+"/track");
  if(isStaff(user.role)) redirect("/admin/dashboard");
  return <section className="space-y-4 py-4">
    <h1 className="text-3xl font-bold">Track order</h1>
    <OrderTracking owner={user.id} number={orderNumber}/>
  </section>;
}
