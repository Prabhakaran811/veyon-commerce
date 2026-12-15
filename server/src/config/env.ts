import "dotenv/config";
import { z } from "zod";

const databaseUrl = z.union([z.literal(""), z.url({ protocol: /^postgres(?:ql)?$/ })]).optional();
const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  CLIENT_URL: z.url({ protocol: /^https?$/ }).default("http://localhost:3000")
    .refine((value) => value === new URL(value).origin || value === new URL(value).origin + "/", {
      message: "Provide a single HTTP origin",
    }).transform((value) => new URL(value).origin),
  DATABASE_URL: databaseUrl,
  DIRECT_URL: databaseUrl,
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).optional(),
});

const result = schema.safeParse(process.env);
if (!result.success) {
  throw new Error("Invalid server environment: " + Object.keys(result.error.flatten().fieldErrors).join(", "));
}
export const env = result.data;
