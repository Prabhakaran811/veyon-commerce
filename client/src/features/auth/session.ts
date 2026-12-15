import { z } from "zod";

export const sessionSchema = z.object({
  id: z.uuid(),
  fullName: z.string(),
  email: z.email(),
  phone: z.string().nullable(),
  profileImageUrl: z.string().nullable(),
  emailVerified: z.boolean(),
  role: z.enum(["SUPER_ADMIN", "ADMIN", "CUSTOMER", "BUSINESS_CUSTOMER"]),
  canLinkGoogle: z.boolean(),
});
export type CustomerSession = z.infer<typeof sessionSchema>;
export const isStaff = (role: CustomerSession["role"]) => role === "ADMIN" || role === "SUPER_ADMIN";
export const sessionKey = ["auth", "session"] as const;
export const authOptionsSchema = z.object({ google: z.boolean(), email: z.boolean() });

export function safeNext(value?: string) {
  return value && /^\/(?:[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\/?)?$/.test(value) ? value : "/account";
}
