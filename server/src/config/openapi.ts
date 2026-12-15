import { authComponents, authPaths } from "../modules/auth/openapi";
import { catalogPaths } from "../modules/catalog/openapi";
import { brandPaths } from "../modules/brands/openapi";
import { productPaths } from "../modules/products/openapi";
import { shoppingPaths } from "../modules/shopping/openapi";
import { customerAccountPaths } from "../modules/customer-account/openapi";
import { checkoutPaths } from "../modules/checkout/openapi";
import { orderPaths } from "../modules/orders/openapi";
import { orderOperationPaths } from "../modules/orders/admin-openapi";
import { invoicePaths } from "../modules/invoices/openapi";

const requestId = { type: "string", format: "uuid" };
const json = (schema: object) => ({ "application/json": { schema } });
const error = (description: string) => ({
  description,
  content: json({
    type: "object",
    required: ["success", "error", "requestId"],
    properties: {
      success: { const: false },
      error: {
        type: "object",
        required: ["code", "message"],
        properties: { code: { type: "string" }, message: { type: "string" } },
      },
      requestId,
    },
  }),
});

function statusResponses(description: string, status: string) {
  return {
    200: {
      description,
      content: json({
        type: "object",
        required: ["success", "data", "requestId"],
        properties: {
          success: { const: true },
          data: { type: "object", required: ["status"], properties: { status: { const: status } } },
          requestId,
        },
      }),
    },
    400: error("Invalid request"),
    429: error("Request limit exceeded"),
    500: error("Unexpected server error"),
  };
}

export const openapi = {
  openapi: "3.1.0",
  info: { title: "VEYON Commerce API", version: "1.0.0" },
  servers: [{ url: "/api/v1" }],
  components: authComponents,
  paths: {
    ...authPaths,
    ...catalogPaths,
    ...brandPaths,
    ...productPaths,
    ...shoppingPaths,
    ...customerAccountPaths,
    ...checkoutPaths,
    ...orderPaths,
    ...orderOperationPaths,
    ...invoicePaths,
    "/health": { get: { summary: "Process liveness", responses: statusResponses("Running", "ok") } },
    "/ready": {
      get: {
        summary: "Database readiness",
        responses: { ...statusResponses("Ready", "ready"), 503: error("Database unavailable") },
      },
    },
  },
};
