import { PageContainer } from "@/components/store-shell";
import { WishlistPage } from "@/features/shopping/views";

export const metadata = { title: "My Wishlist" };

export default function Page() {
  return <PageContainer className="space-y-3 py-4 sm:py-5">
    <h1 className="text-3xl font-bold tracking-tight">My Wishlist</h1>
    <WishlistPage />
  </PageContainer>;
}
