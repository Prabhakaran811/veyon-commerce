import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { z } from "zod";
import { env } from "@/config/env";
import { isStaff, sessionSchema } from "./session";

const sessionResponse = z.object({ success: z.literal(true), data: sessionSchema });
const credentialNames = ["veyon_access", "veyon_refresh", "__Host-veyon_access", "__Host-veyon_refresh"];

export const requireSession = cache(async (path: string, staffOnly: boolean | "super" = false) => {
  const incoming = await cookies();
  const cookie = credentialNames.flatMap((name) => {
    const value = incoming.get(name)?.value;
    return value && /^[A-Za-z0-9_.-]+$/.test(value) ? [name + "=" + value] : [];
  }).join("; ");
  const session = cookie ? await fetch(env.apiUrl + "/auth/session", {
    headers: { cookie }, cache: "no-store", signal: AbortSignal.timeout(5000), redirect: "error",
  }).then(async (response) => response.ok ? sessionResponse.safeParse(await response.json()).data?.data : undefined)
    .catch(() => undefined) : undefined;
  if (!session) redirect("/login?next=" + encodeURIComponent(path));
  if (staffOnly && !isStaff(session.role)) redirect("/account");
  if (staffOnly === "super" && session.role !== "SUPER_ADMIN") redirect("/admin/dashboard");
  return session;
});
