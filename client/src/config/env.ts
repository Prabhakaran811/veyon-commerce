import { z } from "zod";

const apiUrl = z.url({ protocol: /^https?$/ }).refine((value) => {
  const url = new URL(value);
  return /^\/api\/v1\/?$/.test(url.pathname) &&
    !url.username && !url.password && !url.search && !url.hash;
});
const parsed = apiUrl.safeParse(process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:5000/api/v1");
if (!parsed.success) throw new Error("NEXT_PUBLIC_API_URL must be an HTTP(S) URL ending in /api/v1");

export const env = { apiUrl: parsed.data.replace(/\/$/, "") };
