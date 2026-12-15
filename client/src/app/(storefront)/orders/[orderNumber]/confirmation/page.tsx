import { requireSession } from "@/features/auth/server-session";
import { OrderDetails } from "@/features/orders/views";
import { PageContainer } from "@/components/store-shell";
import { redirect } from "next/navigation";
import { isStaff } from "@/features/auth/session";

export const metadata = { title: "Order Confirmation" };
export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{orderNumber:string}> }) {
  const user = await requireSession("/account/orders");
  if (isStaff(user.role)) redirect("/admin/dashboard");
  const { orderNumber } = await params;
  return <PageContainer className="space-y-4 py-4">
    <h1 className="text-3xl font-bold">Order Confirmation</h1>
    <OrderDetails owner={user.id} number={orderNumber} confirmation/>
  </PageContainer>;
}
