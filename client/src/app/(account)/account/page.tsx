import { Avatar } from "@/features/auth/account-menu";
import { GoogleLink } from "@/features/auth/google-link";
import { requireSession } from "@/features/auth/server-session";
import { isStaff } from "@/features/auth/session";
import Link from "next/link";
import { ArrowUpRight, ClipboardList, Mail, MapPin, Phone, ReceiptText } from "lucide-react";

export const metadata = { title: "My Account" };
const shortcuts = [
  { href: "/account/orders", label: "My Orders", icon: ClipboardList, description: "Track deliveries and review past orders." },
  { href: "/account/invoices", label: "My Invoices", icon: ReceiptText, description: "Find and download your invoices." },
  { href: "/account/addresses", label: "Saved Addresses", icon: MapPin, description: "Manage your checkout addresses." },
];

export default async function Page({ searchParams }: { searchParams: Promise<{ google?: string | string[] }> }) {
  const [user, params] = await Promise.all([requireSession("/account"), searchParams]);
  return (
    <section className="space-y-4">
      <div className="space-y-4 rounded-xl border border-border bg-background p-4 shadow-sm sm:p-6">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">My Account</h1>
        <div className="flex items-start gap-3 rounded-lg bg-muted/60 p-3.5">
          <Avatar user={user} />
          <div className="min-w-0 space-y-1.5">
            <p className="break-words font-bold">{user.fullName}</p>
            <p className="flex items-start gap-2 text-sm text-muted-foreground"><Mail size={16} className="mt-0.5 shrink-0" aria-hidden="true" /><span className="break-all">{user.email}</span></p>
            {user.phone && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Phone size={16} className="shrink-0" aria-hidden="true" />{user.phone}</p>}
          </div>
        </div>
        {params.google === "linked" && !user.canLinkGoogle && <p role="status" className="text-sm text-primary">Google account linked.</p>}
        {user.canLinkGoogle && <GoogleLink result={typeof params.google === "string" ? params.google : undefined} />}
      </div>
      {!isStaff(user.role) && <div className="grid gap-3 sm:grid-cols-3">
        {shortcuts.map(({ href, label, icon: Icon, description }) => <Link key={href} href={href}
          className="group grid gap-2 rounded-xl border border-border bg-background p-4 shadow-sm transition-colors hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
          <div className="flex items-center justify-between text-primary">
            <span className="grid size-9 place-items-center rounded-lg bg-accent text-accent-foreground"><Icon size={18} aria-hidden="true" /></span>
            <ArrowUpRight size={16} aria-hidden="true" />
          </div>
          <h2 className="font-semibold group-hover:text-primary">{label}</h2>
          <p className="text-sm text-muted-foreground">{description}</p>
        </Link>)}
      </div>}
    </section>
  );
}
