import { z } from "zod";

export const slug = z.string().trim().max(120).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const optional = (max: number) => z.string().trim().max(max).nullable().optional().transform(value => value === "" ? null : value);
export const baseFields = z.strictObject({
  name: z.string().trim().min(1).max(120),
  slug,
  shortDescription: optional(400),
  description: optional(12000),
  imagePath: z.string().regex(/^taxonomy\/[0-9a-f-]{36}\.(?:png|jpg|webp)$/).nullable().optional(),
  displayOrder: z.number().int().min(0).max(100000),
  active: z.boolean(),
  metaTitle: optional(70),
  metaDescription: optional(160),
});
export const categoryFields = baseFields.extend({ featured: z.boolean() });
export const subcategoryFields = baseFields.extend({ categoryId: z.uuid() });
export const statusFields = z.strictObject({ active: z.boolean() });
export const listFields = z.strictObject({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).default(""),
  status: z.enum(["active", "inactive"]).optional(),
  sort: z.enum(["order", "name", "newest"]).default("order"),
});
export const subcategoryList = listFields.extend({ categoryId: z.uuid().optional() });
export const publicList = listFields.omit({ status: true });
