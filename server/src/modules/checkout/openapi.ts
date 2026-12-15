import { z } from "zod";
import { addressSelection, billingSelection, createInput, extraInput, methodInput, paymentInput, paymentType, quantity, revision, settingsInput, uuid, version, zoneInput } from "./validation";

const parameter = { in: "path", name: "id", required: true, schema: { type: "string", format: "uuid" } };
const csrf = { in: "header", name: "X-VEYON-CSRF", required: true, schema: { const: "1" } };
const body = (input: z.ZodType) => ({
  required: true, content: { "application/json": { schema: z.toJSONSchema(input, { io: "input", unrepresentable: "any" }) } },
});
const op = (summary: string, { input, id = false, write = false, admin = false, created = false }: {
  input?: z.ZodType; id?: boolean; write?: boolean; admin?: boolean; created?: boolean;
} = {}) => ({
  tags: [admin ? "Commerce settings" : "Checkout"], summary, security: [{ AccessCookie: [] }],
  parameters: [...(id ? [parameter] : []), ...(write ? [csrf] : [])],
  requestBody: input ? body(input) : undefined,
  responses: {
    [created ? 201 : 200]: { description: "Success" }, 400: { description: "Invalid input" }, 401: { description: "Sign-in required" },
    403: { description: "Permission or storefront origin check failed" }, 404: { description: "Owned record unavailable" },
    409: { description: "Eligibility, revision or configuration conflict" }, 410: { description: "Checkout session expired" },
  },
});
const session = "/checkout/sessions";
const at = session + "/{id}";
const patch = (summary: string, value: z.ZodType) => ({ patch: op(summary, { id: true, write: true, input: z.object({ version, value }) }) });
const post = (summary: string, value: z.ZodType) => ({ post: op(summary, { id: true, write: true, input: z.object({ version, value }) }) });
const configuration = (value: z.ZodType) => z.object({ version: z.number().int().nonnegative(), value });
const adminPaths = (path: string, name: string, value: z.ZodType, createDelete: boolean) => ({
  [path]: {
    get: op("List " + name, { admin: true }),
    ...(createDelete ? { post: op("Add " + name, { admin: true, write: true, input: configuration(value) }) } : {}),
  },
  [path + "/{id}"]: {
    get: op("Read " + name, { id: true, admin: true }),
    patch: op("Update " + name, { id: true, write: true, admin: true, input: configuration(value) }),
    ...(createDelete ? { delete: op("Delete " + name, { id: true, write: true, admin: true,
      input: z.object({ version: z.number().int().nonnegative() }) }) } : {}),
  },
});

export const checkoutPaths = {
  [session]: { post: op("Start an idempotent cart or Buy Now checkout", { input: createInput, write: true, created: true }) },
  [at]: { get: op("Read and revalidate the customer's checkout", { id: true }) },
  [at + "/address"]: patch("Change delivery address", addressSelection),
  [at + "/billing"]: patch("Change individual or business billing", billingSelection),
  [at + "/items"]: patch("Change Buy Now quantity", z.object({ quantity })),
  [at + "/shipping"]: patch("Choose a delivery method", z.object({ shippingId: uuid })),
  [at + "/payment-preference"]: patch("Set or clear a future payment preference", z.object({ payment: paymentType.nullable() })),
  [at + "/additional-information"]: patch("Save procurement information and instructions", extraInput),
  [at + "/summary"]: { get: op("Read quote and pricing revision", { id: true }) },
  [at + "/shipping-methods"]: { get: op("Read eligible delivery methods", { id: true }) },
  [at + "/validate"]: { post: op("Revalidate the current quote", { id: true, write: true }) },
  [at + "/review"]: post("Mark a validated session ready for future order placement", z.object({ revision, acceptChanges: z.boolean() })),
  [at + "/cancel"]: post("Cancel a checkout", z.null()),
  "/shipping/check-serviceability": {
    get: { ...op("Check door delivery for a state and PIN"), security: [], parameters: [
      { in: "query", name: "pinCode", required: true, schema: { type: "string", pattern: "^[1-9][0-9]{5}$" } },
      { in: "query", name: "stateCode", required: true, schema: { type: "string" } },
    ] },
    post: op("Check configured delivery location", { write: true,
    input: z.object({ pinCode: z.string(), stateCode: z.string() }) }) },
  "/shipping/calculate": { post: op("Calculate shipping from an owned checkout", { write: true, input: z.object({ sessionId: uuid }) }) },
  "/admin/commerce-settings": {
    get: op("Read versioned commerce settings", { admin: true }),
    patch: op("Update seller, tax, delivery and preference configuration", { admin: true, write: true, input: configuration(settingsInput) }),
  },
  ...adminPaths("/admin/shipping-zones", "shipping zone", zoneInput, true),
  ...adminPaths("/admin/shipping-methods", "shipping method", methodInput, true),
  ...adminPaths("/admin/payment-methods", "payment preference", paymentInput, false),
};
