import { randomUUID } from "node:crypto";
import sanitize from "sanitize-html";
import type { z } from "zod";
import { Prisma, type PrismaClient, type Product } from "../../generated/prisma/client";
import { ApiError } from "../../utils/response";
import { productFields, type specification, type templateField } from "./schemas";

export const productMissing = () => new ApiError(404, "PRODUCT_NOT_FOUND", "Product not found");
const invalid = (message: string) => new ApiError(400, "INVALID_PRODUCT", message);
export const visibleProduct = {
  active: true, status: "PUBLISHED", brand: { active: true }, subcategory: { active: true, category: { active: true } },
} satisfies Prisma.ProductWhereInput;
export type ProductInput = Partial<z.infer<typeof productFields>>;

export const fullProduct = {
  brand: { select: { id: true, name: true, slug: true, active: true } },
  subcategory: { select: { id: true, name: true, slug: true, active: true,
    category: { select: { id: true, name: true, slug: true, active: true } } } },
  images: { orderBy: [{ primary: "desc" }, { position: "asc" }, { id: "asc" }] },
  documents: { orderBy: [{ position: "asc" }, { id: "asc" }] },
  specifications: { orderBy: [{ position: "asc" }, { id: "asc" }] },
} satisfies Prisma.ProductInclude;

export const cardProduct = {
  brand: fullProduct.brand, subcategory: fullProduct.subcategory,
  images: { ...fullProduct.images, take: 1 }, specifications: { ...fullProduct.specifications, take: 3 },
} satisfies Prisma.ProductInclude;
export type FullProduct = Prisma.ProductGetPayload<{ include: typeof fullProduct }>;
export type CardProduct = Prisma.ProductGetPayload<{ include: typeof cardProduct }>;
const defaults = {
  status: "DRAFT", trackStock: true, minOrder: 1, increment: 1, gstRate: "0",
  rfqOnly: false, offerEnabled: false, priceIncludesGst: true,
} as const;

export function normalize(value: string) {
  return value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}
export function specificationKey(group: string, name: string, unit?: string | null) {
  return JSON.stringify([normalize(group), normalize(name), unit ? normalize(unit) : ""]);
}
export function safeDescription(value: string) {
  return sanitize(value, {
    allowedTags: ["p", "br", "strong", "b", "em", "i", "ul", "ol", "li", "h2", "h3", "blockquote", "a"],
    allowedAttributes: { a: ["href"] }, allowedSchemes: ["http", "https"], allowProtocolRelative: false,
  });
}

export function templateData(fields: z.infer<typeof templateField>[]) {
  const data = fields.map(field => {
    const options = [...new Map(field.options.map(option => [normalize(option), option])).values()];
    if (field.type === "OPTION" && !options.length) throw invalid("Option fields need at least one allowed value");
    return { ...field, options: field.type === "OPTION" ? options : [], key: specificationKey(field.group, field.name, field.unit) };
  });
  if (new Set(data.map(item => item.key)).size !== data.length) throw invalid("Specification fields must be unique within their group and unit");
  return data;
}

function specificationData(fields: z.infer<typeof specification>[], template: { key: string; type: string; options: string[] }[]) {
  const data = fields.map(field => {
    const key = specificationKey(field.group, field.name, field.unit);
    const definition = template.find(item => item.key === key);
    if (definition && definition.type !== field.type) throw invalid(field.name + " must use its template data type");
    let valueKey = normalize(field.value);
    if (field.type === "NUMBER") {
      if (!/^[+-]?\d{1,18}(?:\.\d{1,8})?$/.test(valueKey)) throw invalid(field.name + " must be numeric");
      valueKey = new Prisma.Decimal(valueKey).toString();
    }
    if (field.type === "BOOLEAN" && !["true", "false"].includes(valueKey)) throw invalid(field.name + " must be true or false");
    if (field.type === "OPTION" && definition && !definition.options.some(option => normalize(option) === valueKey)) {
      throw invalid("Select a valid option for " + field.name);
    }
    return { ...field, key, valueKey };
  });
  if (new Set(data.map(item => item.key)).size !== data.length) throw invalid("Remove duplicate specifications");
  return data;
}

const toDate = (value: string | Date | null | undefined) => value ? new Date(value) : value;
const money = (value: string | Prisma.Decimal | null | undefined) => value == null ? null : new Prisma.Decimal(value);
export function validateBusiness(data: Partial<Product>) {
  const mrp = money(data.mrp);
  const selling = money(data.sellingPrice);
  const offer = money(data.offerPrice);
  if (mrp && selling?.gt(mrp)) throw invalid("Selling price must not exceed MRP");
  if (offer && selling && offer.gte(selling)) throw invalid("Offer price must be lower than selling price");
  const start = toDate(data.offerStart);
  const end = toDate(data.offerEnd);
  if (start && end && end <= start) throw invalid("Offer end must be after its start");
  if (data.maxOrder != null && data.maxOrder < (data.minOrder ?? 1)) throw invalid("Maximum order quantity must be at least the minimum");
  if (data.status !== "PUBLISHED") return;
  if (!data.name || !data.mpn || !data.brandId || !data.subcategoryId) throw invalid("Publishing requires a name, MPN, brand and subcategory");
  if (!data.rfqOnly && (!mrp || !selling)) throw invalid("Publishing requires MRP and selling price unless the product is quote only");
  if (!data.rfqOnly && data.offerEnabled && (!offer || !start || !end)) throw invalid("An enabled offer requires a price, start and end");
}

export function translateProductError(error: unknown): never {
  const code = typeof error === "object" && error && "code" in error ? error.code : undefined;
  if (code === "P2002") throw new ApiError(409, "PRODUCT_CONFLICT", "The slug, SKU or brand and MPN combination is already in use");
  if (code === "P2025") throw productMissing();
  if (code === "P2003") throw new ApiError(409, "PRODUCT_REFERENCED", "A required record changed or the product is referenced");
  throw error;
}

export async function lockProduct(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT id FROM "Product" WHERE id = ${id}::uuid FOR UPDATE`;
  const row = await tx.product.findUnique({ where: { id } });
  if (!row) throw productMissing();
  return row;
}

const slugName = (name: string) => name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
  .replace(/[^a-z0-9]+/g, "-").slice(0, 100).replace(/^-+|-+$/g, "") || "product";
const sku = () => "VEY-" + randomUUID().toUpperCase();

async function saveInTransaction(tx: Prisma.TransactionClient, input: ProductInput, actor: string, id?: string) {
  const old = id ? await lockProduct(tx, id) : undefined;
  const opening = old?.status === "DRAFT" && !old.publishedAt && old.quantity === 0 &&
    !old.reserved && !old.allocated && !old.backordered;
  if (old && !opening && input.quantity !== undefined && input.quantity !== old.quantity) throw invalid("Use Inventory Management to adjust available stock.");
  if (old && !opening && input.lowStock !== undefined && input.lowStock !== old.lowStock) throw invalid("Use Inventory Management to change the low-stock threshold.");
  if (old && input.trackStock === false && (old.reserved || old.allocated || old.backordered)) {
    throw invalid("Stock tracking must remain enabled while units are committed to orders.");
  }
  if (old?.status === "ARCHIVED" && input.status && input.status !== "ARCHIVED" && input.status !== "DRAFT") {
    throw invalid("Restore an archived product to draft before publishing");
  }
  const { categoryId, specifications, ...fields } = input;
  const changes = {
    ...fields,
    offerStart: toDate(fields.offerStart) as Date | null | undefined,
    offerEnd: toDate(fields.offerEnd) as Date | null | undefined,
    ...(fields.mpn !== undefined ? { mpnKey: fields.mpn ? normalize(fields.mpn) : null } : {}),
    ...(fields.description !== undefined ? { description: fields.description ? safeDescription(fields.description) : null } : {}),
  };
  const merged = { ...defaults, ...old, ...Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined)) } as Partial<Product>;
  validateBusiness(merged);
  const subcategory = merged.subcategoryId ? await tx.subcategory.findUnique({
    where: { id: merged.subcategoryId }, include: { category: true, specificationTemplate: { include: { fields: true } } },
  }) : null;
  if ((merged.subcategoryId && !subcategory) || (categoryId && subcategory && subcategory.categoryId !== categoryId)) {
    throw invalid("Select a subcategory belonging to the selected category");
  }
  if (categoryId && !subcategory && !await tx.category.count({ where: { id: categoryId } })) throw invalid("Select an existing category");
  const brand = merged.brandId ? await tx.brand.findUnique({ where: { id: merged.brandId }, select: { active: true } }) : null;
  if (merged.brandId && !brand) throw invalid("Select an existing brand");
  if (merged.status === "PUBLISHED" && old?.status !== "PUBLISHED" && (!brand?.active || !subcategory?.active || !subcategory.category.active)) {
    throw invalid("Publish with an active brand, category and subcategory");
  }
  const publishedAt = merged.status === "PUBLISHED" ? old?.publishedAt ?? new Date() : undefined;
  const specData = specifications ? specificationData(specifications, subcategory?.specificationTemplate?.fields ?? []) : undefined;
  if (old) {
    return tx.product.update({
      where: { id: old.id },
      data: { ...changes, publishedAt, updatedById: actor,
        specifications: specData ? { deleteMany: {}, create: specData } : undefined },
      include: fullProduct,
    });
  }
  if (!fields.name) throw invalid("Enter a product name");
  const generatedSlug = slugName(fields.name) + "-" + randomUUID().slice(0, 8);
  return tx.product.create({
    data: { ...changes, name: fields.name, slug: fields.slug ?? generatedSlug, sku: fields.sku ?? sku(),
      publishedAt, createdById: actor, updatedById: actor,
      specifications: specData ? { create: specData } : undefined },
    include: fullProduct,
  });
}

export const saveProduct = (db: PrismaClient, input: ProductInput, actor: string, id?: string) =>
  db.$transaction(tx => saveInTransaction(tx, input, actor, id)).catch(translateProductError);
export const bulkProducts = (db: PrismaClient, ids: string[], change: ProductInput, actor: string) =>
  db.$transaction(async tx => {
    for (const id of [...new Set(ids)].sort()) await saveInTransaction(tx, change, actor, id);
    return { updated: new Set(ids).size };
  }, { timeout: 20000 }).catch(translateProductError);

export function duplicateProduct(db: PrismaClient, id: string, actor: string) {
  return db.$transaction(async tx => {
    await lockProduct(tx, id);
    const record = await tx.product.findUniqueOrThrow({
      where: { id }, include: { specifications: true },
    });
    const newName = record.name.slice(0, 192) + " (copy)";
    return tx.product.create({
      data: {
        ...record, id: undefined, createdAt: undefined, updatedAt: undefined, publishedAt: null, mpn: null, mpnKey: null,
        quantity: 0, reserved: 0, allocated: 0, backordered: 0,
        name: newName, slug: slugName(newName) + "-" + randomUUID().slice(0, 8),
        sku: sku(), status: "DRAFT", active: false, offerEnabled: false, featured: false, newArrival: false, bestSeller: false,
        createdById: actor, updatedById: actor,
        specifications: { create: record.specifications.map(field => ({
          group: field.group, name: field.name, key: field.key, type: field.type,
          value: field.value, valueKey: field.valueKey, unit: field.unit, filterable: field.filterable, position: field.position,
        })) },
      },
      include: fullProduct,
    });
  }).catch(translateProductError);
}
