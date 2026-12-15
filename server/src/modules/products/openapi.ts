import { z } from "zod";
import { bulkStatus, changeStatus, changeStock, documentUpdate, imageOrder, imageUpdate, productFields, templateInput } from "./schemas";

const id = { in: "path", name: "id", required: true, schema: { type: "string", format: "uuid" } };
const assetId = { ...id, name: "assetId" };
const slug = { in: "path", name: "slug", required: true, schema: { type: "string" } };
const csrf = { in: "header", name: "X-VEYON-CSRF", required: true, schema: { const: "1" } };
const query = (name: string, schema: object = { type: "string" }) => ({ in: "query", name, schema });
const uuidQuery = (name: string) => query(name, { type: "string", format: "uuid" });
const search = query("search");
const filters = [
  search, query("searchBy", { enum: ["all", "name", "mpn", "sku"] }),
  ...["category", "subcategory", "brand", "minPrice", "maxPrice", "availability", "specifications"].map(name => query(name)),
  ...["featured", "inStock", "onOffer", "newArrival"].map(name => query(name, { enum: ["true", "false"] })),
  query("sort", { enum: ["order", "relevance", "price-asc", "price-desc", "name-asc", "name-desc", "newest", "discount"] }),
  query("page", { type: "integer", minimum: 1 }), query("limit", { type: "integer", minimum: 1, maximum: 100 }),
];
const json = (schema: z.ZodType) => ({ "application/json": { schema: z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) } });
const media = (types: string[]) => Object.fromEntries(types.map(type => [type, { schema: { type: "string", format: "binary" } }]));
const imageMedia = media(["image/png", "image/jpeg", "image/webp"]);
const pdfMedia = media(["application/pdf"]);

function operation(summary: string, options: { admin?: boolean; write?: boolean; params?: object[]; body?: object; status?: number; file?: boolean } = {}) {
  return {
    tags: [options.admin ? "Product administration" : "Products"], summary,
    security: options.admin ? [{ AccessCookie: [] }] : undefined,
    parameters: [...(options.params ?? []), ...(options.write ? [csrf] : [])],
    requestBody: options.body ? { required: true, content: options.body } : undefined,
    responses: {
      [options.status ?? 200]: { description: "Success", ...(options.file ? { content: { ...imageMedia, ...pdfMedia } } : {}) },
      400: { description: "Invalid request" }, 404: { description: "Product, file or template unavailable" },
      ...(options.admin ? { 401: { description: "Authentication required" }, 403: { description: "Super Admin session or origin verification required" },
        409: { description: "Uniqueness or record dependency conflict" }, 415: { description: "Unsupported file content" } } : {}),
    },
  };
}

const read = (summary: string, params: object[] = []) => operation(summary, { admin: true, params });
const write = (summary: string, params: object[] = [], body?: object, status = 200) =>
  operation(summary, { admin: true, write: true, params, body, status });
const download = query("download", { enum: ["1"] });

export const productPaths = {
  "/products": { get: operation("List published products", { params: filters }) },
  "/products/featured": { get: operation("List featured products", { params: filters }) },
  "/products/new-arrivals": { get: operation("List new arrivals", { params: filters }) },
  "/products/offers": { get: operation("List products with a currently valid offer", { params: filters }) },
  "/products/filters": { get: operation("Return available filter facets and counts", { params: filters }) },
  "/products/search/suggestions": { get: operation("Suggest matching products, prioritizing exact MPN and SKU", { params: [{ ...search, required: true }] }) },
  "/products/{slug}": { get: operation("Read published product details", { params: [slug] }) },
  "/products/{slug}/related": { get: operation("List related published products", { params: [slug] }) },
  "/products/assets/{id}": { get: operation("Read an approved product image or PDF", { params: [id, download], file: true }) },
  "/admin/products": { get: read("List and filter all products", [...filters, query("status")]), post: write("Create a product", [], json(productFields), 201) },
  "/admin/products/options": { get: read("List brand and category choices and Storage capabilities") },
  "/admin/products/summary": { get: read("Read catalogue inventory and publication totals") },
  "/admin/products/price-preview": { post: write("Preview Decimal price, tax and savings", [], json(productFields.pick({
    mrp: true, sellingPrice: true, offerPrice: true, offerEnabled: true, offerStart: true, offerEnd: true, gstRate: true, priceIncludesGst: true, rfqOnly: true,
  }))) },
  "/admin/products/bulk-status": { patch: write("Update publication and visibility for multiple products", [], json(bulkStatus)) },
  "/admin/products/{id}": { get: read("Read product for editing", [id]),
    patch: write("Update product", [id], json(productFields.partial())), delete: write("Delete a never-published product", [id]) },
  "/admin/products/{id}/status": { patch: write("Update publication, active or featured state", [id], json(changeStatus)) },
  "/admin/products/{id}/stock": { patch: write("Update stock and availability", [id], json(changeStock)) },
  "/admin/products/{id}/duplicate": { post: write("Duplicate metadata and specifications as a draft", [id], undefined, 201) },
  "/admin/products/{id}/images": { post: write("Upload a product image", [id], imageMedia, 201) },
  "/admin/products/{id}/images/reorder": { patch: write("Reorder product images", [id], json(imageOrder)) },
  "/admin/products/{id}/images/{assetId}": {
    patch: write("Update alt text or primary image, or replace the file", [id, assetId], { ...json(imageUpdate), ...imageMedia }),
    delete: write("Remove the image", [id, assetId]),
  },
  "/admin/products/{id}/documents": { post: write("Upload a PDF", [id], pdfMedia, 201) },
  "/admin/products/{id}/documents/{assetId}": {
    patch: write("Update document metadata or replace the PDF", [id, assetId], { ...json(documentUpdate), ...pdfMedia }),
    delete: write("Remove the PDF", [id, assetId]),
  },
  "/admin/products/{id}/assets/{assetId}": { get: operation("Preview a draft or published file as Super Admin", { admin: true, params: [id, assetId, download], file: true }) },
  "/admin/specification-templates": { get: read("List specification templates", [uuidQuery("subcategoryId")]),
    post: write("Create a subcategory specification template", [], json(templateInput), 201) },
  "/admin/specification-templates/{id}": { get: read("Read a template", [id]),
    patch: write("Replace template metadata and fields", [id], json(templateInput)), delete: write("Delete a template", [id]) },
};
