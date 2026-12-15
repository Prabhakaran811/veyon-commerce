import { Router, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import type { PrismaClient } from "../../generated/prisma/client";
import { getIdentity, requireAuth, requireCsrf, requireRole } from "../../middleware/auth";
import type { AuthService } from "../auth/service";
import { ApiError, sendData, sendError } from "../../utils/response";
import { action, entries, ids, merge, parse, quantity, type Action } from "./schemas";
import { accountShopping, guestShopping, shoppingMetrics } from "./service";

export function shoppingRouter(db: PrismaClient | undefined, auth: AuthService) {
  const router = Router();
  const database = () => {
    if (!db) throw new ApiError(503, "SHOPPING_UNAVAILABLE", "Shopping data is unavailable");
    return db;
  };
  const limiter = rateLimit({
    windowMs: 60_000, limit: 100, standardHeaders: "draft-8", legacyHeaders: false,
    handler: (req, res) => sendError(req, res, new ApiError(429, "RATE_LIMITED", "Too many shopping requests")),
  });
  router.use(["/cart", "/wishlist"], limiter, (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  const id = (res: Response) => getIdentity(res).user.id;
  const itemId = (req: Request) => parse(z.uuid(), req.params.itemId);
  const update = (read: (req: Request) => Action) => async (req: Request, res: Response) =>
    sendData(req, res, await accountShopping(database(), id(res), parse(action, read(req))));

  router.post("/cart/validate", async (req, res) => {
    const body = parse(z.object({ entries, action: action.optional() }).strict(), req.body);
    sendData(req, res, await guestShopping(database(), body.entries, body.action));
  });
  router.use(["/cart", "/wishlist"], requireAuth(auth), requireRole("CUSTOMER", "BUSINESS_CUSTOMER"), (req, res, next) => {
    if (req.method === "GET" || req.method === "HEAD") return next();
    return requireCsrf(req, res, next);
  });
  router.get("/cart", async (req, res) => sendData(req, res, await accountShopping(database(), id(res))));
  router.get("/cart/summary", async (req, res) => sendData(req, res, (await accountShopping(database(), id(res))).summary));
  router.get("/wishlist", async (req, res) => {
    const { page, limit } = parse(z.object({ page: z.coerce.number().int().min(1).max(100).default(1), limit: z.coerce.number().int().min(1).max(100).default(24) }), req.query);
    const { items, wishlistCount } = await accountShopping(database(), id(res));
    const rows = items.filter(row => row.list === "WISHLIST");
    sendData(req, res, { items: rows.slice((page - 1) * limit, page * limit), total: wishlistCount, page, limit });
  });
  router.get("/wishlist/summary", async (req, res) => {
    const count = await database().shoppingItem.count({ where: { customerId: id(res), list: "WISHLIST" } });
    sendData(req, res, { count });
  });
  router.post("/cart/actions", async (req, res) => {
    const body = parse(z.object({ expectedAccount: z.uuid(), action }).strict(), req.body);
    if (body.expectedAccount !== id(res)) throw new ApiError(409, "SHOPPING_ACCOUNT_CHANGED", "Your signed-in account changed.");
    sendData(req, res, await accountShopping(database(), id(res), body.action));
  });
  for (const [base, list] of [["/cart", "CART"], ["/wishlist", "WISHLIST"]] as const) {
    router.post(base + "/items", update(req => ({
      type: "add", list, ...parse(z.object({ productId: z.uuid(), quantity: quantity.optional() }).strict(), req.body),
    })));
    router.delete(base + "/items/:itemId", update(req => ({ type: "remove", list, productIds: [itemId(req)] })));
    router.delete(base + "/items", update(req => ({ type: "remove", list, productIds: parse(z.object({ productIds: ids }).strict(), req.body).productIds })));
    router.post(base + "/merge", async (req, res) => {
      const body = parse(merge, req.body);
      if (body.expectedAccount && body.expectedAccount !== id(res)) {
        throw new ApiError(409, "SHOPPING_ACCOUNT_CHANGED", "Your signed-in account changed during sync.");
      }
      sendData(req, res, await accountShopping(database(), id(res), undefined, body));
    });
  }
  router.patch("/cart/items/:itemId", update(req => ({
    type: "quantity", productId: itemId(req), quantity: parse(z.object({ quantity }).strict(), req.body).quantity,
  })));
  router.patch("/cart/selection", update(req => ({
    type: "select", ...parse(z.object({ productIds: ids, selected: z.boolean() }).strict(), req.body),
  })));
  for (const [path, from, to, keep] of [
    ["/cart/items/:itemId/save-for-later", "CART", "SAVED", false],
    ["/cart/items/:itemId/move-to-cart", "SAVED", "CART", false],
    ["/cart/items/:itemId/move-to-wishlist", "CART", "WISHLIST", false],
    ["/wishlist/items/:itemId/add-to-cart", "WISHLIST", "CART", true],
    ["/wishlist/items/:itemId/move-to-cart", "WISHLIST", "CART", false],
  ] as const) router.post(path, update(req => ({ type: "transfer", from, to, keep, productIds: [itemId(req)] })));
  router.get("/admin/shopping/metrics", requireAuth(auth), requireRole("SUPER_ADMIN"), async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    sendData(req, res, await shoppingMetrics(database()));
  });
  return router;
}
