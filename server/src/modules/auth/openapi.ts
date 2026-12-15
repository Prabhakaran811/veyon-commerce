import { z } from "zod";
import { emailBody, linkBody, loginBody, registerBody, resetBody, tokenBody } from "./schemas";

const error = (description: string) => ({
  description,
  content: {
    "application/json": {
      schema: { $ref: "#/components/schemas/AuthError" },
    },
  },
});
const object = (properties: Record<string, object>) => ({ type: "object", required: Object.keys(properties), properties });
const flag = (key: string) => object({ [key]: { const: true } });
const user = { $ref: "#/components/schemas/SessionUser" };
const secured = [{ AccessCookie: [] }];
const csrf = {
  in: "header", name: "X-VEYON-CSRF", required: true, schema: { const: "1" },
  description: "Send from the configured storefront origin with credentials included.",
};
const query = (name: string, required: boolean, description: string) => ({
  in: "query", name, required, description, schema: { type: "string" },
});
const redirect = {
  303: {
    description: "Redirect to Google or a storefront result page",
    headers: { Location: { schema: { type: "string", format: "uri" } } },
  },
  400: error("Invalid request"),
  429: error("Request limit exceeded"),
};
function response(data: object, description: string) {
  return {
    description,
    content: { "application/json": { schema: object({
      success: { const: true }, data, requestId: { type: "string", format: "uuid" },
    }) } },
  };
}

function read(summary: string, data: object, security?: object[]) {
  return {
    tags: ["Authentication"], summary, security,
    responses: {
      200: response(data, "Success"),
      401: error("Authentication required"),
      403: error("Insufficient privileges"),
      429: error("Rate limit exceeded"),
      500: error("Internal server error"),
    },
  };
}

function write(summary: string, data: object, input?: z.ZodType, status = 200, security?: object[]) {
  return {
    tags: ["Authentication"], summary, security, parameters: [csrf],
    requestBody: input ? {
      required: true,
      content: { "application/json": { schema: z.toJSONSchema(input, { io: "input", unrepresentable: "any" }) } },
    } : undefined,
    responses: {
      [status]: response(data, status === 202 ? "Request accepted" : "Success"),
      400: error("Invalid request or token"),
      401: error("Invalid credentials or session"),
      403: error("Origin, permission or email verification check failed"),
      429: error("Rate limit exceeded"),
      500: error("Internal server error"),
      503: error("Authentication provider unavailable"),
    },
  };
}

export const authPaths = {
  "/auth/options": { get: read("Get configured authentication methods", object({ google: { type: "boolean" }, email: { type: "boolean" } })) },
  "/auth/register": { post: write("Register a customer and request email verification", flag("accepted"), registerBody, 202) },
  "/auth/login": { post: write("Authenticate with email and password", user, loginBody) },
  "/auth/google": { get: {
    tags: ["Authentication"], summary: "Start Google OpenID Connect",
    parameters: [query("next", false, "Relative storefront destination")], responses: redirect,
  } },
  "/auth/google/callback": { get: {
    tags: ["Authentication"], summary: "Verify the Google response and complete sign-in or linking",
    parameters: [query("state", true, "Opaque OAuth state"), query("code", false, "Authorization code"), query("error", false, "Provider error")],
    responses: redirect,
  } },
  "/auth/google/link": { post: write("Confirm the existing password and start linking Google",
    object({ url: { type: "string", format: "uri" } }), linkBody, 200, secured) },
  "/auth/refresh": { post: write("Rotate the refresh credential", user, undefined, 200, [{ RefreshCookie: [] }]) },
  "/auth/logout": { post: write("Revoke the current session and clear cookies", flag("signedOut")) },
  "/auth/me": { get: read("Read the access-token identity", user, secured) },
  "/auth/session": { get: read("Read session identity without issuing credentials", user, [...secured, { RefreshCookie: [] }]) },
  "/auth/forgot-password": { post: write("Request a password reset link", flag("accepted"), emailBody, 202) },
  "/auth/reset-password": { post: write("Consume a reset token and revoke previous sessions", flag("reset"), resetBody) },
  "/auth/verify-email": { post: write("Consume an email verification token", flag("verified"), tokenBody) },
  "/auth/resend-verification": { post: write("Request a new verification link", flag("accepted"), emailBody, 202) },
  "/admin/session": { get: read("Check a staff-authorized API session", user, secured) },
};

export const authComponents = {
  securitySchemes: {
    AccessCookie: { type: "apiKey", in: "cookie", name: "veyon_access", description: "__Host-veyon_access in production" },
    RefreshCookie: { type: "apiKey", in: "cookie", name: "veyon_refresh", description: "__Host-veyon_refresh in production" },
  },
  schemas: {
    SessionUser: object({
      id: { type: "string", format: "uuid" }, fullName: { type: "string" }, email: { type: "string", format: "email" },
      phone: { type: ["string", "null"] }, profileImageUrl: { type: ["string", "null"] },
      role: { enum: ["SUPER_ADMIN", "ADMIN", "CUSTOMER", "BUSINESS_CUSTOMER"] },
      emailVerified: { type: "boolean" }, canLinkGoogle: { type: "boolean" },
    }),
    AuthError: object({
      success: { const: false }, error: object({ code: { type: "string" }, message: { type: "string" } }),
      requestId: { type: "string", format: "uuid" },
    }),
  },
};
