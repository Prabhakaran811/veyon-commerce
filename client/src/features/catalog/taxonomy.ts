import { z } from "zod";

export const itemSchema = z.object({
  id: z.uuid(), slug: z.string(), name: z.string(), shortDescription: z.string().nullable(),
  description: z.string().nullable(), imagePath: z.string().nullable(), imageUrl: z.string().nullable(),
  displayOrder: z.number(), active: z.boolean(), metaTitle: z.string().nullable(),
  metaDescription: z.string().nullable(), createdAt: z.string(),
});
export const subSchema = itemSchema.extend({ productCount: z.number().int().nonnegative() });
export const publicCategorySchema = itemSchema.extend({ featured: z.boolean(), subcategories: z.array(subSchema) });
export const adminItemSchema = itemSchema.extend({
  featured: z.boolean().optional(),
  _count: z.object({ subcategories: z.number() }).optional(),
  categoryId: z.uuid().optional(),
  category: z.object({ id: z.uuid(), name: z.string() }).optional(),
  productCount: z.number().optional(),
});

export const listing = <T>(schema: z.ZodType<T>) => z.object({
  items: z.array(schema), total: z.number(), page: z.number(), limit: z.number(),
});
export type TaxonomyItem = z.infer<typeof adminItemSchema>;
export type PublicCategory = z.infer<typeof publicCategorySchema>;
export type Kind = "categories" | "subcategories";
export const publicCategoriesKey = ["catalog", "public", "categories"] as const;
export const adminCatalogKey = ["catalog", "admin"] as const;
export const inputStyle = "w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-ring";
