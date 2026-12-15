import { z } from "zod";

export const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
export const username = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9_.-]{2,39}$/);
const password = z.string().min(12).max(128);
const existingPassword = z.string().min(1).max(128);
const confirmation = { password, confirmPassword: z.string().max(128) };
export const registerBody = z.strictObject({
  fullName: z.string().trim().min(2).max(120),
  email,
  phone: z.union([z.literal(""), z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/)
    .refine((value) => value.replace(/\D/g, "").length >= 7 && value.replace(/\D/g, "").length <= 15)]).optional(),
  ...confirmation,
  acceptTerms: z.literal(true),
}).refine((body) => body.password === body.confirmPassword, { path: ["confirmPassword"] });

export const loginBody = z.strictObject({ email: z.union([email, username]), password: existingPassword, rememberMe: z.boolean().default(false) });
export const emailBody = z.strictObject({ email });
const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const tokenBody = z.strictObject({ token });
export const resetBody = z.strictObject({ token, ...confirmation })
  .refine((body) => body.password === body.confirmPassword, { path: ["confirmPassword"] });
export const linkBody = z.strictObject({ password: existingPassword });
export const callbackQuery = z.object({ code: z.string().max(4096).optional(), state: token, error: z.string().optional() });
export const googleQuery = z.strictObject({ next: z.string().max(512).optional() });

export function safeDestination(path?: string) {
  return path && /^\/(?:[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\/?)?$/.test(path) ? path : "/account";
}
