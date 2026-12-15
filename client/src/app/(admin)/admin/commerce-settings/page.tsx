import { requireSession } from "@/features/auth/server-session";
import { CommerceSettingsPage } from "@/features/checkout/admin";

export const metadata = { title: "Commerce Settings" };

export default async function Page() {
  await requireSession("/admin/commerce-settings", "super");
  return <section className="space-y-5">
    <h1 className="text-3xl font-bold tracking-tight">Commerce Settings</h1>
    <CommerceSettingsPage />
  </section>;
}
