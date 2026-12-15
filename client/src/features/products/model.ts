import { z } from "zod";
import { listing } from "@/features/catalog/taxonomy";
import { env } from "@/config/env";

export const productKey = ["products"] as const;
export const statuses = ["DRAFT", "PUBLISHED", "ARCHIVED"] as const;
export const stock = ["IN_STOCK", "LIMITED_STOCK", "OUT_OF_STOCK", "BACKORDER", "ON_REQUEST"] as const;
export const stockLabels = {
  IN_STOCK: "In Stock", LIMITED_STOCK: "Limited Stock", OUT_OF_STOCK: "Out of Stock",
  BACKORDER: "Available on Backorder", ON_REQUEST: "Available on Request",
};
export const units = ["PIECE", "BOX", "METER", "SET", "PACK"] as const;
export const types = ["TEXT", "NUMBER", "BOOLEAN", "OPTION"] as const;
export const documentTypes = ["DATASHEET", "USER_MANUAL", "INSTALLATION_GUIDE", "WIRING_DIAGRAM", "BROCHURE", "TECHNICAL_DRAWING", "OTHER"] as const;
export const sorts = [
  ["relevance", "Relevance"], ["price-asc", "Price: Low to High"], ["price-desc", "Price: High to Low"],
  ["name-asc", "Name: A to Z"], ["name-desc", "Name: Z to A"], ["newest", "Newest arrivals"], ["discount", "Highest discount"],
] as const;
const nullable = z.string().nullable();
const reference = z.object({ id: z.uuid(), name: z.string(), slug: z.string(), active: z.boolean() });
const subcategory = reference.extend({ category: reference });
const image = z.object({ id: z.uuid(), url: z.string(), alt: z.string(), primary: z.boolean().optional(), position: z.number().optional() });
const document = z.object({ id: z.uuid(), url: z.string(), title: z.string(), type: z.enum(documentTypes), size: z.number(), position: z.number().optional() });
const specification = z.object({ id: z.uuid(), group: z.string(), name: z.string(), value: z.string(), unit: nullable });
const price = z.object({
  effective: z.string(), final: z.string(), mrp: nullable, savings: z.string(), discount: z.number(),
  gst: z.string(), gstRate: z.string(), onOffer: z.boolean(), priceIncludesGst: z.boolean(), offerEnd: z.string().optional(),
});
const identity = z.object({
  id: z.uuid(), slug: z.string(), name: z.string(), sku: z.string(), mpn: nullable, model: nullable, series: nullable,
  shortDescription: nullable, condition: z.enum(["NEW", "REFURBISHED"]), brand: reference.nullable(),
  subcategory: subcategory.nullable(), images: z.array(image), price: price.nullable(), rfqOnly: z.boolean(),
  dispatch: nullable, minOrder: z.number(), unit: z.enum(units), featured: z.boolean(), newArrival: z.boolean(), bestSeller: z.boolean(),
});
export const cardSchema = identity.extend({ availability: z.enum(stock), specifications: z.array(specification) });
const measurements = {
  weight: nullable, packageWeight: nullable, weightUnit: nullable, length: nullable, width: nullable,
  height: nullable, dimensionUnit: nullable, packageContents: nullable, warrantyDuration: nullable, warrantyType: nullable,
  warrantyDescription: nullable, returnEligible: z.boolean(), returnPolicy: nullable, maxOrder: z.number().nullable(),
  increment: z.number(),
};
export const detailSchema = cardSchema.extend({
  description: nullable, country: nullable, hsn: nullable, metaTitle: nullable, metaDescription: nullable,
  ...measurements, documents: z.array(document),
});
export const adminSpec = specification.extend({ type: z.enum(types), filterable: z.boolean(), position: z.number() });
export const adminProductSchema = identity.extend({
  ...measurements, description: nullable, country: nullable, hsn: nullable, metaTitle: nullable, metaDescription: nullable,
  keywords: nullable, brandId: z.uuid().nullable(), subcategoryId: z.uuid().nullable(), status: z.enum(statuses), active: z.boolean(),
  createdAt: z.string(), publishedAt: nullable, stockStatus: z.enum(stock), availability: z.enum(stock),
  mrp: nullable, sellingPrice: nullable, offerPrice: nullable, gstRate: z.string(), priceIncludesGst: z.boolean(),
  offerEnabled: z.boolean(), offerStart: nullable, offerEnd: nullable, quantity: z.number(), lowStock: z.number(),
  trackStock: z.boolean(), allowBackorder: z.boolean(), displayOrder: z.number(),
  documents: z.array(document).optional(), specifications: z.array(adminSpec),
});
export const templateFieldSchema = adminSpec.omit({ id: true, value: true }).extend({ options: z.array(z.string()) });
export const templateSchema = z.object({ id: z.uuid(), subcategoryId: z.uuid(), name: z.string(), fields: z.array(templateFieldSchema) });
export const optionsSchema = z.object({
  images: z.boolean(), documents: z.boolean(), imageLimit: z.number(), documentLimit: z.number(),
  categories: z.array(reference.extend({ subcategories: z.array(reference) })), brands: z.array(reference),
});
const option = z.object({ value: z.string(), label: z.string(), count: z.number() });
export const filtersSchema = z.object({
  categories: z.array(option), subcategories: z.array(option), brands: z.array(option), availability: z.array(option),
  specifications: z.array(option.extend({ key: z.string(), group: z.string(), name: z.string(), unit: nullable })),
  min: nullable, max: nullable,
});
export const cardsPage = listing(cardSchema);
export const adminPage = listing(adminProductSchema);
export type Product = z.infer<typeof cardSchema>;
export type ProductDetail = z.infer<typeof detailSchema>;
export type AdminProduct = z.infer<typeof adminProductSchema>;
export type ProductOptions = z.infer<typeof optionsSchema>;
export type ProductSpec = z.infer<typeof adminSpec>;
export type TemplateField = z.infer<typeof templateFieldSchema>;
export type ProductFilters = z.infer<typeof filtersSchema>;
export const assetUrl = (path: string) => env.apiUrl + path;
export const rupees = (value: string) => new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR", maximumFractionDigits: value.endsWith(".00") ? 0 : 2,
  minimumFractionDigits: value.endsWith(".00") ? 0 : 2,
}).format(Number(value));
export const productSlug = (value: string) => value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
  .replace(/[^a-z0-9]+/g, "-").slice(0, 120).replace(/^-+|-+$/g, "");
