"use client";

import Image from "next/image";
import Link from "next/link";
import { ChevronDown, UserRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";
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
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    function dismissOutside(event: PointerEvent) {
      const details = menu.current;
      if (details?.open && event.target instanceof Node && !details.contains(event.target)) {
        details.open = false;
      }
    }
    document.addEventListener("pointerdown", dismissOutside, true);
    return () => document.removeEventListener("pointerdown", dismissOutside, true);
  }, []);
  if (session.isPending) return <span role="status" className="text-sm text-muted-foreground">Checking account…</span>;
  if (!session.data) {
    return (
      <nav aria-label="Account" className="flex items-center gap-1 text-xs font-semibold sm:gap-2 sm:text-sm">
        <Link href="/login" aria-label="Sign in" title="Sign in" className="inline-flex min-h-9 items-center justify-center gap-2 rounded-lg px-1.5 hover:bg-muted hover:text-primary sm:px-2">
          <UserRound aria-hidden="true" size={18} /><span className="hidden sm:inline">Sign in</span>
        </Link>
        <Link href="/register" className="inline-flex min-h-9 items-center rounded-lg border border-border px-2 hover:border-primary/40 hover:text-primary sm:px-3">Register</Link>
      </nav>
    );
  }
  const user = session.data;
  return (
    <details ref={menu} className="relative text-sm" onKeyDown={event => {
      const details = menu.current;
      if (event.key !== "Escape" || !details?.open) return;
      event.stopPropagation();
      details.open = false;
      details.querySelector("summary")?.focus();
    }}>
      <summary aria-label={user.fullName} className="flex cursor-pointer list-none items-center gap-1 rounded-lg px-1 py-1 font-semibold hover:bg-muted sm:gap-2 [&::-webkit-details-marker]:hidden">
        <Avatar key={user.id} user={user} /><span className="hidden max-w-28 truncate xl:inline">{user.fullName}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <nav aria-label="Account" className="absolute right-0 z-10 mt-2 grid w-52 gap-1 rounded-md border border-border bg-background p-2 shadow-lg"
        onClick={event => {
          if (event.target instanceof Element && event.target.closest("a") && menu.current) {
            menu.current.open = false;
          }
        }}>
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
