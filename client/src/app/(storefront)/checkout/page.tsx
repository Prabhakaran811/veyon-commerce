import { redirect } from "next/navigation";
import { PageContainer } from "@/components/store-shell";
import { requireSession } from "@/features/auth/server-session";
import { isStaff } from "@/features/auth/session";
import { CheckoutPage } from "@/features/checkout/page";

export const metadata = { title: "Checkout" };
export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await requireSession("/checkout");
  if (isStaff(user.role)) redirect("/cart");
  return <PageContainer className="space-y-5 py-8">
    <h1 className="text-3xl font-bold tracking-tight">Checkout</h1>
    <CheckoutPage owner={user.id} />
  </PageContainer>;
}
