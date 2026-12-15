"use client";

import { useState, type FormEvent } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { ApiRequestError, postApiData } from "@/services/api";
import { ensureAccess, useAuthOptions } from "./use-session";

export function GoogleLink({ result }: { result?: string }) {
  const options = useAuthOptions();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function link(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = new FormData(event.currentTarget).get("password");
    setBusy(true);
    setError("");
    try {
      await ensureAccess();
      const { data } = await postApiData("/auth/google/link", { password }, z.object({
        url: z.url({ protocol: /^https$/, hostname: /^accounts\.google\.com$/ }),
      }));
      window.location.assign(data.url);
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : "Google linking failed. Try again.");
      setBusy(false);
    }
  }
  if (result === "linked") return <p role="status" className="text-sm text-primary">Your Google account is linked.</p>;
  if (!options.data?.google) return null;
  return (
    <form onSubmit={link} className="space-y-3 border-t border-border pt-5">
      <h2 className="font-semibold">Link Google</h2>
      <p className="text-sm text-muted-foreground">Confirm your password, then choose the verified Google account with the same email address.</p>
      <label htmlFor="link-password" className="block text-sm font-medium">Current password</label>
      <input id="link-password" name="password" type="password" autoComplete="current-password" required maxLength={128}
        className="w-full rounded-md border border-input px-3 py-2 text-sm" />
      {(error || result) && <p role="alert" className="text-sm text-destructive">{error || "Google linking could not be completed. Try again."}</p>}
      <Button type="submit" variant="secondary" disabled={busy}>{busy ? "Please wait…" : "Confirm and continue"}</Button>
    </form>
  );
}
