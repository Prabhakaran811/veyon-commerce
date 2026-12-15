import { z } from "zod";
import { slug } from "../catalog/schemas";
import { ApiError } from "../../utils/response";

const text = (max: number) => z.string().trim().max(max).nullable().optional().transform(value => value === "" ? null : value);
const amount = z.string().regex(/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/);
const measure = z.string().regex(/^(?:0|[1-9]\d{0,8})(?:\.\d{1,3})?$/).nullable().optional();
const optionalAmount = amount.nullable().optional();
const int = (min: number) => z.number().int().min(min).max(1_000_000_000);
const id = z.uuid().nullable().optional();
export const statuses = ["DRAFT", "PUBLISHED", "ARCHIVED"] as const;
export const availability = ["IN_STOCK", "LIMITED_STOCK", "OUT_OF_STOCK", "BACKORDER", "ON_REQUEST"] as const;
export const documentTypes = ["DATASHEET", "USER_MANUAL", "INSTALLATION_GUIDE", "WIRING_DIAGRAM", "BROCHURE", "TECHNICAL_DRAWING", "OTHER"] as const;
export const specTypes = ["TEXT", "NUMBER", "BOOLEAN", "OPTION"] as const;
const specBase = {
  group: z.string().trim().min(1).max(80), name: z.string().trim().min(1).max(120),
  type: z.enum(specTypes), unit: text(32), filterable: z.boolean().default(false), position: int(0).default(0),
};
export const specification = z.strictObject({ ...specBase, value: z.string().trim().min(1).max(200) });
export const templateField = z.strictObject({ ...specBase, options: z.array(z.string().trim().min(1).max(200)).max(50).default([]) });
export const templateInput = z.strictObject({ subcategoryId: z.uuid(), name: z.string().trim().min(1).max(120), fields: z.array(templateField).max(50) });
export const productFields = z.strictObject({
  name: z.string().trim().min(1).max(200),
  slug: slug.refine(value => !["featured", "offers", "new-arrivals", "filters", "search", "assets"].includes(value), "This slug is reserved").optional(),
  sku: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_.-]{0,79}$/).optional(),
  categoryId: id, subcategoryId: id, brandId: id,
  mpn: text(120), model: text(120), series: text(120), country: text(120),
  condition: z.enum(["NEW", "REFURBISHED"]).optional(),
  shortDescription: text(600), description: text(30000),
  mrp: optionalAmount, sellingPrice: optionalAmount, offerEnabled: z.boolean().optional(), offerPrice: optionalAmount,
  offerStart: z.iso.datetime({ offset: true }).nullable().optional(), offerEnd: z.iso.datetime({ offset: true }).nullable().optional(),
  gstRate: z.string().regex(/^\d{1,3}(?:\.\d{1,2})?$/).refine(v => Number(v) <= 100).optional(),
  hsn: z.string().regex(/^\d{4}(?:\d{2}){0,2}$/).nullable().optional(),
  priceIncludesGst: z.boolean().optional(), rfqOnly: z.boolean().optional(),
  quantity: int(0).optional(), lowStock: int(0).optional(), minOrder: int(1).optional(), maxOrder: int(1).nullable().optional(),
  increment: int(1).optional(), unit: z.enum(["PIECE", "BOX", "METER", "SET", "PACK"]).optional(),
  trackStock: z.boolean().optional(), allowBackorder: z.boolean().optional(), dispatch: text(160), availability: z.enum(availability).optional(),
  weight: measure, packageWeight: measure, weightUnit: z.enum(["kg", "g"]).nullable().optional(),
  length: measure, width: measure, height: measure, dimensionUnit: z.enum(["mm", "cm", "m"]).nullable().optional(),
  warrantyDuration: text(100), warrantyType: text(100), warrantyDescription: text(3000),
  packageContents: text(3000), returnEligible: z.boolean().optional(), returnPolicy: text(3000),
  active: z.boolean().optional(), status: z.enum(statuses).optional(), featured: z.boolean().optional(),
  newArrival: z.boolean().optional(), bestSeller: z.boolean().optional(), keywords: text(500),
  metaTitle: text(70), metaDescription: text(160), displayOrder: int(0).optional(),
  specifications: z.array(specification).max(80).optional(),
});
export const changeStatus = productFields.pick({ status: true, active: true, featured: true }).refine(data => Object.values(data).some(value => value !== undefined));
export const changeStock = productFields.pick({ quantity: true, lowStock: true, trackStock: true, allowBackorder: true, availability: true })
  .refine(data => Object.values(data).some(value => value !== undefined));
export const bulkStatus = z.strictObject({ ids: z.array(z.uuid()).min(1).max(50), change: changeStatus });
export const imageUpdate = z.strictObject({ alt: z.string().trim().max(200).optional(), primary: z.boolean().optional() });
export const imageOrder = z.strictObject({ ids: z.array(z.uuid()).min(1).max(10) });
export const documentUpdate = z.strictObject({
  title: z.string().trim().min(1).max(160).optional(), type: z.enum(documentTypes).optional(), position: int(0).optional(),
});
const flag = z.enum(["true", "false"]).transform(value => value === "true").optional();
const slugFilter = z.string().trim().min(1).max(120).optional();
const filterSpec = z.array(z.strictObject({ key: z.string().min(1).max(250), value: z.string().min(1).max(240) })).max(24);
const specsParam = z.string().max(7000).optional().transform((value, ctx) => {
  if (!value) return [];
  try {
    const parsed = filterSpec.safeParse(JSON.parse(value));
    if (parsed.success) return parsed.data;
  } catch { /* Report invalid query input below. */ }
  ctx.addIssue({ code: "custom", message: "Invalid specifications filter" });
  return z.NEVER;
});
export const productQuery = z.strictObject({
  search: z.string().trim().max(160).default(""),
  searchBy: z.enum(["all", "name", "mpn", "sku"]).default("all"),
  category: slugFilter, subcategory: z.string().trim().min(1).max(241).optional(), brand: slugFilter,
  minPrice: amount.optional(), maxPrice: amount.optional(), availability: z.enum(availability).optional(),
  inStock: flag, featured: flag, onOffer: flag, newArrival: flag, specifications: specsParam,
  sort: z.enum(["relevance", "price-asc", "price-desc", "name-asc", "name-desc", "newest", "discount", "order"]).default("relevance"),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export const adminQuery = productQuery.extend({ status: z.enum(statuses).optional() });
export function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new ApiError(400, "INVALID_PRODUCT_INPUT", (issue.path.join(".") || "Request") + " — " + issue.message);
  }
  return result.data;
}
