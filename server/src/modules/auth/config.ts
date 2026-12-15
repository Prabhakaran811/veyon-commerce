import { randomBytes } from "node:crypto";
import { z } from "zod";
import { env } from "../../config/env";

const optionalSecret = z.preprocess((value) => value || undefined, z.string().min(32).optional());
const optionalText = z.preprocess((value) => value || undefined, z.string().min(1).optional());
const duration = (fallback: string) => z.string().regex(/^[1-9]\d{0,5}[smhd]$/).default(fallback)
  .transform((value) => Number(value.slice(0, -1)) * ({ s: 1, m: 60, h: 3600, d: 86400 } as const)[value.slice(-1) as "s" | "m" | "h" | "d"]);
const production = env.NODE_ENV === "production";
const parsed = z.object({
  JWT_ACCESS_SECRET: optionalSecret,
  JWT_REFRESH_SECRET: optionalSecret,
  JWT_ACCESS_EXPIRES_IN: duration("15m").pipe(z.number().min(30).max(900)),
  JWT_REFRESH_EXPIRES_IN: duration("7d").pipe(z.number().min(900).max(30 * 86400)),
  GOOGLE_CLIENT_ID: optionalText,
  GOOGLE_CLIENT_SECRET: optionalText,
  GOOGLE_CALLBACK_URL: z.url({ protocol: /^https?$/ }).default("http://localhost:5000/api/v1/auth/google/callback"),
  SMTP_HOST: optionalText,
  SMTP_PORT: z.enum(["465", "587"]).default("465").transform(Number),
  SMTP_USER: optionalText,
  SMTP_PASSWORD: optionalText,
  SMTP_FROM: z.preprocess((value) => value || undefined, z.email().optional()),
}).safeParse(process.env);
if (!parsed.success) throw new Error("Invalid auth environment: " + Object.keys(parsed.error.flatten().fieldErrors).join(", "));
const values = parsed.data;
const callback = new URL(values.GOOGLE_CALLBACK_URL);
const googleEnabled = Boolean(values.GOOGLE_CLIENT_ID && values.GOOGLE_CLIENT_SECRET);
if (production && (!values.JWT_ACCESS_SECRET || !values.JWT_REFRESH_SECRET || !env.CLIENT_URL.startsWith("https://"))) {
  throw new Error("Production authentication requires both JWT secrets and an HTTPS CLIENT_URL");
}
if (values.JWT_ACCESS_SECRET && values.JWT_ACCESS_SECRET === values.JWT_REFRESH_SECRET) {
  throw new Error("JWT access and refresh secrets must be different");
}
if (googleEnabled && (callback.pathname !== "/api/v1/auth/google/callback" || callback.search ||
    callback.hash || callback.username || callback.password || callback.hostname !== new URL(env.CLIENT_URL).hostname ||
    (production && callback.protocol !== "https:"))) {
  throw new Error("Google callback must use the storefront hostname and the configured callback path");
}

export const authConfig = {
  production,
  origin: env.CLIENT_URL,
  accessSecret: values.JWT_ACCESS_SECRET ?? randomBytes(48).toString("hex"),
  refreshSecret: values.JWT_REFRESH_SECRET ?? randomBytes(48).toString("hex"),
  accessSeconds: values.JWT_ACCESS_EXPIRES_IN,
  refreshSeconds: values.JWT_REFRESH_EXPIRES_IN,
  google: googleEnabled ? {
    clientId: values.GOOGLE_CLIENT_ID!,
    clientSecret: values.GOOGLE_CLIENT_SECRET!,
    callback: values.GOOGLE_CALLBACK_URL,
  } : undefined,
  smtp: values.SMTP_HOST && values.SMTP_USER && values.SMTP_PASSWORD && values.SMTP_FROM ? {
    host: values.SMTP_HOST, port: values.SMTP_PORT, user: values.SMTP_USER,
    password: values.SMTP_PASSWORD, from: values.SMTP_FROM,
  } : undefined,
};
