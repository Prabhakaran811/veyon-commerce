import { z } from "zod";
import { listing } from "@/features/catalog/taxonomy";

export const brandSchema = z.object({
  id: z.uuid(), name: z.string(), slug: z.string(), country: z.string().nullable(), websiteUrl: z.string().nullable(),
  shortDescription: z.string().nullable(), description: z.string().nullable(),
  logoPath: z.string().nullable().optional(), bannerPath: z.string().nullable().optional(),
  logoUrl: z.string().nullable(), bannerUrl: z.string().nullable(), active: z.boolean(), featured: z.boolean(),
  displayOrder: z.number(), createdAt: z.string(), productCount: z.number().int().nonnegative(),
  metaTitle: z.string().nullable(), metaDescription: z.string().nullable(),
});
export const brandListSchema = listing(brandSchema);
export const summarySchema = z.object({ total: z.number(), active: z.number(), inactive: z.number(), featured: z.number(), images: z.boolean() });
export type Brand = z.infer<typeof brandSchema>;
export const brandsKey = ["brands"] as const;
export const brandNameSlug = (value: string) => value.normalize("NFKD").replace(/\p{M}/gu, "")
  .toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 120).replace(/^-+|-+$/g, "");
