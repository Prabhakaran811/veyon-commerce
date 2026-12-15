import { z } from "zod";
import { addressInput, businessInput, gstinRequest } from "./validation";
import { addressPatch, businessPatch } from "./service";

const id = { in: "path", name: "id", required: true, schema: { type: "string", format: "uuid" } };
const csrf = { in: "header", name: "X-VEYON-CSRF", required: true, schema: { const: "1" } };
const account = { in: "header", name: "X-VEYON-Account", required: false, schema: { type: "string", format: "uuid" },
  description: "Reject if the session belongs to a different account. The session always determines ownership." };
const json = (schema: object) => ({ "application/json": { schema } });
const operation = (summary: string, options: { public?: boolean; id?: boolean; mutation?: boolean; create?: boolean; input?: z.ZodType; description?: string } = {}) => ({
  tags: ["Customer account"], summary, description: options.description,
  security: options.public ? [] : [{ AccessCookie: [] }],
  parameters: [...(options.id ? [id] : []), ...(options.public ? [] : [account]), ...(options.mutation ? [csrf] : [])],
  requestBody: options.input ? { required: true, content: json(z.toJSONSchema(options.input, { io: "input", unrepresentable: "any" })) } : undefined,
  responses: {
    [options.create ? 201 : 200]: { description: "Successful response using the VEYON API envelope" },
    ...(!options.public ? { 400: { description: "Invalid input" }, 401: { description: "Authentication required" },
      403: { description: "Customer role or valid storefront origin required" }, 404: { description: "Owned record not found" },
      409: { description: "Account or saved record conflict" }, 429: { description: "Request rate exceeded" } } : {}),
  },
});

export const customerAccountPaths = {
  "/locations/india/states": { get: operation("List Indian states and union territories with GST state codes", { public: true }) },
  "/account/addresses": {
    get: operation("List the customer's saved addresses"),
    post: operation("Create a saved address", { mutation: true, create: true, input: addressInput }),
  },
  "/account/addresses/{id}": {
    get: operation("Read an owned address", { id: true }),
    patch: operation("Edit an owned address", { id: true, mutation: true, input: addressPatch }),
    delete: operation("Delete an address and reassign defaults when applicable", { id: true, mutation: true }),
  },
  "/account/addresses/{id}/default-delivery": { patch: operation("Set default delivery address", { id: true, mutation: true }) },
  "/account/addresses/{id}/default-billing": { patch: operation("Set default billing address", { id: true, mutation: true }) },
  "/account/billing-profiles": {
    get: operation("List the customer's business billing profiles"),
    post: operation("Create a business billing profile", { mutation: true, create: true, input: businessInput }),
  },
  "/account/billing-profiles/{id}": {
    get: operation("Read an owned billing profile", { id: true }),
    patch: operation("Edit an owned billing profile", { id: true, mutation: true, input: businessPatch }),
    delete: operation("Delete an owned billing profile", { id: true, mutation: true }),
  },
  "/account/billing-profiles/{id}/default": { patch: operation("Set default business billing profile", { id: true, mutation: true }) },
  "/account/billing-profiles/validate-gstin": {
    post: operation("Check GSTIN format, checksum and state code", {
      mutation: true, input: gstinRequest, description: "Performs local format checks only. Government registration is never marked verified.",
    }),
  },
};
