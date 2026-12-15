import { z } from "zod";
import { listFields, slug } from "../catalog/schemas";

export const nameKey = (name: string) => name.normalize("NFKC").trim().toLowerCase();
export const brandSlugFromName = (name: string) => name.normalize("NFKD").replace(/\p{M}/gu, "")
  .toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 120).replace(/^-+|-+$/g, "");
export const brandSlug = slug.refine(value => value !== "featured", "This slug is reserved");
const text = (max: number) => z.string().trim().max(max).nullable().optional().transform(value => value === "" ? null : value);
const website = z.url({ protocol: /^https?$/ }).max(2048)
  .refine(value => { const url = URL.parse(value); return Boolean(url && !url.username && !url.password); }, "Enter a website URL without credentials");
export const brandFields = z.strictObject({
  name: z.string().trim().min(1).max(120), slug: brandSlug.optional(),
  shortDescription: text(400), description: text(12000),
  websiteUrl: z.union([z.literal(""), website]).nullable().optional().transform(value => value === "" ? null : value),
  country: text(100), displayOrder: z.number().int().min(0).max(100000).optional(),
  active: z.boolean().optional(), featured: z.boolean().optional(),
  metaTitle: text(70), metaDescription: text(160),
});
const featured = z.enum(["true", "false"]).transform(value => value === "true").optional();
export const brandList = listFields.extend({
  featured, letter: z.string().regex(/^[A-Z]$/).optional(),
  sort: z.enum(["order", "name", "name-desc", "newest"]).default("name"),
});
export const publicBrandList = brandList.omit({ status: true });
