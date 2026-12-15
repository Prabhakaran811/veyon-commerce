const uuid = { type: "string", format: "uuid" };
const idParameter = { in: "path", name: "itemId", required: true, schema: uuid };
const pageParameter = { in: "query", name: "page", schema: { type: "integer", minimum: 1, default: 1 } };
const limitParameter = { in: "query", name: "limit", schema: { type: "integer", minimum: 1, maximum: 100, default: 24 } };
const csrf = { in: "header", name: "X-VEYON-CSRF", required: true, schema: { type: "string", enum: ["1"] } };
const count = { type: "integer", minimum: 1, maximum: 1000000 };
const ids = { type: "array", items: uuid, minItems: 1, maxItems: 100 };
const body = (properties: object, required: string[]) => ({
  required: true, content: { "application/json": { schema: { type: "object", properties, required } } },
});
const entry = {
  type: "object", required: ["productId", "list", "quantity", "selected", "addedAt"],
  properties: {
    productId: uuid, list: { type: "string", enum: ["CART", "SAVED", "WISHLIST"] }, quantity: count,
    selected: { type: "boolean" }, addedAt: { type: "string", format: "date-time" },
    lastPrice: { type: ["string", "null"], description: "Optional historical price used only to detect a change." },
  },
};
const entries = { type: "array", items: entry, maxItems: 300 };
const merge = body({ token: uuid, entries, expectedAccount: uuid }, ["token", "entries"]);
const operation = (summary: string, opts: { guest?: boolean; write?: boolean; item?: boolean; parameters?: object[]; requestBody?: object } = {}) => ({
  tags: ["Shopping"], summary,
  description: opts.item ? "itemId is the catalog product UUID within the authenticated customer's list." : undefined,
  security: opts.guest ? [] : [{ AccessCookie: [] }],
  parameters: [...(opts.item ? [idParameter] : []), ...(opts.write && !opts.guest ? [csrf] : []), ...opts.parameters ?? []],
  requestBody: opts.requestBody,
  responses: {
    200: { description: "Successful shopping response" }, 400: { description: "Invalid input" },
    401: { description: "Authentication required" }, 403: { description: "Unauthorized role or request origin" },
    404: { description: "Item not present in this account" }, 409: { description: "Availability, quantity, or account conflict" },
    429: { description: "Request rate exceeded" },
  },
});
const add = body({ productId: uuid, quantity: count }, ["productId"]);
const bulk = body({ productIds: ids }, ["productIds"]);
const move = (summary: string) => ({ post: operation(summary, { write: true, item: true }) });

export const shoppingPaths = {
  "/cart": { get: operation("Read customer cart, wishlist, saved items and selected totals") },
  "/cart/summary": { get: operation("Read selected cart totals and GST breakdown") },
  "/cart/validate": { post: operation("Validate or update guest shopping inputs", { guest: true, write: true, requestBody: body({ entries, action: { type: "object" } }, ["entries"]) }) },
  "/cart/actions": { post: operation("Apply one atomic account shopping action", {
    write: true, requestBody: body({ expectedAccount: uuid, action: { type: "object" } }, ["expectedAccount", "action"]),
  }) },
  "/cart/items": { post: operation("Add to cart", { write: true, requestBody: add }), delete: operation("Remove cart products", { write: true, requestBody: bulk }) },
  "/cart/items/{itemId}": {
    patch: operation("Set cart quantity", { write: true, item: true, requestBody: body({ quantity: count }, ["quantity"]) }),
    delete: operation("Remove cart product", { write: true, item: true }),
  },
  "/cart/merge": { post: operation("Idempotently merge guest lists into a customer account", { write: true, requestBody: merge }) },
  "/cart/selection": { patch: operation("Select or deselect cart products", { write: true, requestBody: body({ productIds: ids, selected: { type: "boolean" } }, ["productIds", "selected"]) }) },
  "/cart/items/{itemId}/save-for-later": move("Save cart product for later"),
  "/cart/items/{itemId}/move-to-cart": move("Return a saved product to cart"),
  "/cart/items/{itemId}/move-to-wishlist": move("Move cart product to wishlist"),
  "/wishlist": { get: operation("Read a page of the customer wishlist", { parameters: [pageParameter, limitParameter] }) },
  "/wishlist/summary": { get: operation("Read wishlist count") },
  "/wishlist/items": { post: operation("Add to wishlist", { write: true, requestBody: add }), delete: operation("Remove wishlist products", { write: true, requestBody: bulk }) },
  "/wishlist/items/{itemId}": { delete: operation("Remove wishlist product", { write: true, item: true }) },
  "/wishlist/merge": { post: operation("Idempotently merge guest lists into a customer account", { write: true, requestBody: merge }) },
  "/wishlist/items/{itemId}/add-to-cart": move("Add a wishlist product to cart and keep it saved"),
  "/wishlist/items/{itemId}/move-to-cart": move("Move a wishlist product to cart"),
  "/admin/shopping/metrics": { get: operation("Read aggregate shopping activity as Super Admin") },
};
