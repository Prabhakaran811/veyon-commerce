import { PageContainer } from "@/components/store-shell";
import { CartPage } from "@/features/shopping/views";

export const metadata = { title: "Shopping Cart" };

export default function Page() {
  return <PageContainer className="space-y-5 py-8">
    <h1 className="text-3xl font-bold tracking-tight">Shopping Cart</h1>
    <CartPage />
  </PageContainer>;
}
