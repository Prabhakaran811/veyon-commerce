import { z } from "zod";
import { statusFields } from "../catalog/schemas";
import { brandFields } from "./schemas";

const id = { in: "path", name: "id", required: true, schema: { type: "string", format: "uuid" } };
const slug = { in: "path", name: "slug", required: true, schema: { type: "string" } };
const kind = { in: "path", name: "kind", required: true, schema: { enum: ["logo", "banner"] } };
const csrf = { in: "header", name: "X-VEYON-CSRF", required: true, schema: { const: "1" } };
const query = (name: string, schema: object) => ({ in: "query", name, schema });
const filters = [
  query("page", { type: "integer", minimum: 1 }), query("limit", { type: "integer", minimum: 1, maximum: 100 }),
  query("search", { type: "string" }), query("letter", { pattern: "^[A-Z]$" }),
  query("featured", { enum: ["true", "false"] }), query("sort", { enum: ["order", "name", "name-desc", "newest"] }),
];

function operation(summary: string, admin: boolean, parameters: object[] = [], input?: z.ZodType, result = 200) {
  return {
    tags: ["Brands"], summary, security: admin ? [{ AccessCookie: [] }] : undefined, parameters,
    requestBody: input ? { required: true, content: { "application/json": { schema: z.toJSONSchema(input, { io: "input", unrepresentable: "any" }) } } } : undefined,
    responses: {
      [result]: { description: "Success" }, 400: { description: "Invalid request" },
      ...(admin ? { 401: { description: "Authentication required" }, 403: { description: "Super Admin or CSRF verification required" } } : {}),
      404: { description: "Brand not found" }, 409: { description: "Duplicate, concurrent change or dependent records" },
    },
  };
}

export const brandPaths = {
  "/brands": { get: operation("List active brands", false, filters) },
  "/brands/featured": { get: operation("List active featured brands", false, filters) },
  "/brands/{slug}": { get: operation("Read an active brand", false, [slug]) },
  "/admin/brands": {
    get: operation("List brands", true, [...filters, query("status", { enum: ["active", "inactive"] })]),
    post: operation("Create brand", true, [csrf], brandFields, 201),
  },
  "/admin/brands/summary": { get: operation("Read brand totals and image capability", true) },
  "/admin/brands/{id}": {
    get: operation("Read brand", true, [id]), patch: operation("Update brand", true, [id, csrf], brandFields.partial()),
    delete: operation("Delete unreferenced brand", true, [id, csrf]),
  },
  "/admin/brands/{id}/status": { patch: operation("Set brand status", true, [id, csrf], statusFields) },
  "/admin/brands/{id}/images/{kind}": {
    post: {
      ...operation("Upload or replace a brand image up to 2 MB", true, [id, kind, csrf]),
      requestBody: { required: true, content: Object.fromEntries(["image/png", "image/jpeg", "image/webp"].map(mime => [
        mime, { schema: { type: "string", format: "binary" } },
      ])) },
    },
    delete: operation("Remove a brand image", true, [id, kind, csrf]),
  },
};
