"use client";

import Image from "next/image";
import Link from "next/link";
import { ChevronDown, UserRound } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { postApiData } from "@/services/api";
import { isStaff, type CustomerSession } from "./session";
import { useSession } from "./use-session";

export function Avatar({ user }: { user: CustomerSession }) {
  const [failed, setFailed] = useState(false);
  const initials = user.fullName.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  return (
    <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-full bg-accent text-xs font-bold text-accent-foreground">
      {user.profileImageUrl && !failed && /^https:\/\/[a-z0-9.-]+\.googleusercontent\.com\//i.test(user.profileImageUrl)
        ? <Image unoptimized src={user.profileImageUrl} width={36} height={36} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
        : initials}
    </span>
  );
}

export function SignOutButton({ className }: { className?: string }) {
  const [status, setStatus] = useState<"idle" | "busy" | "error">("idle");
  async function signOut() {
    setStatus("busy");
    try {
      await postApiData("/auth/logout", undefined, z.object({ signedOut: z.literal(true) }));
      // A new document drops prefetched route payloads from the signed-in session.
      window.location.assign(new URL("/", window.location.origin));
    } catch {
      setStatus("error");
    }
  }
  return <>
    <button type="button" disabled={status === "busy"} onClick={() => void signOut()} className={className}>
      {status === "busy" ? "Signing out…" : "Sign out"}
    </button>
    {status === "error" && <p role="alert" className="px-3 text-destructive">Sign-out failed. Try again.</p>}
  </>;
}

export function AccountMenu() {
  const session = useSession();
  if (session.isPending) return <span role="status" className="text-sm text-muted-foreground">Checking account…</span>;
  if (!session.data) {
    return (
      <nav aria-label="Account" className="flex items-center gap-4 text-sm font-semibold">
        <Link href="/login" className="inline-flex items-center gap-2 hover:text-primary">
          <UserRound aria-hidden="true" size={16} /> Sign in
        </Link>
        <Link href="/register" className="hover:text-primary">Register</Link>
      </nav>
    );
  }
  const user = session.data;
  return (
    <details className="relative text-sm">
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-md px-1 py-1 font-semibold [&::-webkit-details-marker]:hidden">
        <Avatar key={user.id} user={user} /><span className="max-w-36 truncate">{user.fullName}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <nav aria-label="Account" className="absolute right-0 z-10 mt-2 grid w-52 gap-1 rounded-md border border-border bg-background p-2 shadow-lg">
        <Link className="rounded px-3 py-2 hover:bg-muted" href="/account">My Account</Link>
        {!isStaff(user.role) && <>
          <Link className="rounded px-3 py-2 hover:bg-muted" href="/account/orders">My Orders</Link>
          <Link className="rounded px-3 py-2 hover:bg-muted" href="/account/invoices">My Invoices</Link>
          <Link className="rounded px-3 py-2 hover:bg-muted" href="/account/addresses">Saved Addresses</Link>
          <Link className="rounded px-3 py-2 hover:bg-muted" href="/account/billing">Business Billing Profiles</Link>
          <Link className="rounded px-3 py-2 hover:bg-muted" href="/wishlist">My Wishlist</Link>
          <Link className="rounded px-3 py-2 hover:bg-muted" href="/cart">My Cart</Link>
          <Link className="rounded px-3 py-2 hover:bg-muted" href="/cart#saved-for-later">Saved for Later</Link>
        </>}
        {isStaff(user.role) && <Link className="rounded px-3 py-2 hover:bg-muted" href="/admin/dashboard">Admin Dashboard</Link>}
        <SignOutButton className="rounded px-3 py-2 text-left hover:bg-muted" />
      </nav>
    </details>
  );
}
