import { Avatar } from "@/features/auth/account-menu";
import { GoogleLink } from "@/features/auth/google-link";
import { requireSession } from "@/features/auth/server-session";

export const metadata = { title: "My Account" };

export default async function Page({ searchParams }: { searchParams: Promise<{ google?: string | string[] }> }) {
  const [user, params] = await Promise.all([requireSession("/account"), searchParams]);
  return (
    <section className="space-y-6 rounded-xl border border-border bg-background p-6 sm:p-9">
      <h1 className="text-3xl font-bold tracking-tight">My Account</h1>
      <div className="flex items-center gap-3">
        <Avatar user={user} />
        <div><p className="font-semibold">{user.fullName}</p><p className="break-all text-sm text-muted-foreground">{user.email}</p></div>
      </div>
      {user.phone && <p className="text-sm">Mobile number {user.phone}</p>}
      {params.google === "linked" && !user.canLinkGoogle && <p role="status" className="text-sm text-primary">Google account linked.</p>}
      {user.canLinkGoogle && <GoogleLink result={typeof params.google === "string" ? params.google : undefined} />}
    </section>
  );
}
