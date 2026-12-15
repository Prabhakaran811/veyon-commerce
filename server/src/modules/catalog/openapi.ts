import { z } from "zod";
import { categoryFields, statusFields, subcategoryFields } from "./schemas";

const auth = [{ AccessCookie: [] }];
const csrf = { name: "X-VEYON-CSRF", in: "header", required: true, schema: { const: "1" } };
const id = { name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } };
const slug = { name: "slug", in: "path", required: true, schema: { type: "string" } };
const filters = [
  { name: "page", schema: { type: "integer", default: 1 } },
  { name: "limit", schema: { type: "integer", default: 20, maximum: 100 } },
  { name: "search", schema: { type: "string" } },
  { name: "sort", schema: { enum: ["order", "name", "newest"] } },
].map(field => ({ in: "query", ...field }));
const status = { name: "status", in: "query", schema: { enum: ["active", "inactive"] } };
const parent = { name: "categoryId", in: "query", schema: { type: "string", format: "uuid" } };

function operation(summary: string, options: { admin?: boolean; write?: boolean; success?: number; parameters?: object[]; input?: z.ZodType } = {}) {
  return {
    tags: [options.admin ? "Catalogue administration" : "Catalogue"],
    summary,
    security: options.admin ? auth : undefined,
    parameters: [...(options.parameters ?? []), ...(options.write ? [csrf] : [])],
    requestBody: options.input ? { required: true, content: {
      "application/json": { schema: z.toJSONSchema(options.input, { io: "input", unrepresentable: "any" }) },
    } } : undefined,
    responses: {
      [options.success ?? 200]: { description: "Success", content: { "application/json": { schema: {
        type: "object", required: ["success", "data", "requestId"], properties: {
          success: { const: true }, data: {}, requestId: { type: "string", format: "uuid" },
        },
      } } } },
      400: { description: "Invalid input" },
      ...(options.admin ? { 401: { description: "Authentication required" }, 403: { description: "Super Admin or CSRF verification required" } } : {}),
      404: { description: "Record unavailable" },
      409: { description: "Duplicate slug, invalid parent, or dependent records" },
      503: { description: "Catalogue service unavailable" },
    },
  };
}

export const catalogPaths = {
  "/categories": { get: operation("List published categories with published subcategories", { parameters: filters }) },
  "/categories/{slug}": { get: operation("Read a published category", { parameters: [slug] }) },
  "/categories/{slug}/subcategories": { get: operation("List published subcategories of a published category", { parameters: [slug, ...filters] }) },
  "/admin/catalog/summary": { get: operation("Read catalogue totals", { admin: true }) },
  "/admin/catalog/options": { get: operation("Read catalogue image availability", { admin: true }) },
  "/admin/catalog/parents": { get: operation("List parent category choices", { admin: true }) },
  "/admin/catalog/images": { post: {
    ...operation("Upload a PNG, JPEG, or WebP image up to 2 MB", { admin: true, write: true, success: 201 }),
    requestBody: { required: true, content: Object.fromEntries(["image/png", "image/jpeg", "image/webp"].map(type => [type, {
      schema: { type: "string", format: "binary" },
    }])) },
  } },
  ...Object.fromEntries(([
    ["categories", "category", categoryFields, [status]],
    ["subcategories", "subcategory", subcategoryFields, [status, parent]],
  ] as const).flatMap(([plural, single, fields, extra]) => [
    ["/admin/" + plural, {
      get: operation("List " + plural, { admin: true, parameters: [...filters, ...extra] }),
      post: operation("Create " + single, { admin: true, write: true, success: 201, input: fields }),
    }],
    ["/admin/" + plural + "/{id}", {
      get: operation("Read " + single, { admin: true, parameters: [id] }),
      patch: operation("Edit " + single, { admin: true, write: true, parameters: [id], input: fields.partial() }),
      delete: operation("Delete unreferenced " + single, { admin: true, write: true, parameters: [id] }),
    }],
    ["/admin/" + plural + "/{id}/status", {
      patch: operation("Change " + single + " publication status", { admin: true, write: true, parameters: [id], input: statusFields }),
    }],
  ])),
};
