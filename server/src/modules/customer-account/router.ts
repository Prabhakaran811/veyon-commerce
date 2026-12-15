import { Router, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import type { PrismaClient } from "../../generated/prisma/client";
import { getIdentity, requireAuth, requireCsrf, requireRole } from "../../middleware/auth";
import { ApiError, sendData, sendError } from "../../utils/response";
import type { AuthService } from "../auth/service";
import { addressPatch, businessPatch, deleteAddress, deleteBusiness, missing, ownedAddress, ownedBusiness, parse, saveAddress, saveBusiness, withoutOwner } from "./service";
import { addressInput, businessInput, gstinError, gstinRequest, states } from "./validation";

export function customerAccountRouter(database: PrismaClient | undefined, auth: AuthService) {
  const router = Router();
  const db = () => {
    if (!database) throw new ApiError(503, "ACCOUNT_DATA_UNAVAILABLE", "Customer account data is unavailable.");
    return database;
  };
  const owner = (res: Response) => getIdentity(res).user.id;
  const id = (value: unknown) => parse(z.uuid(), value);
  const addresses = "/account/addresses";
  const billing = "/account/billing-profiles";
  const limiter = rateLimit({
    windowMs: 60_000, limit: 80, standardHeaders: "draft-8", legacyHeaders: false,
    handler: (req, res) => sendError(req, res, new ApiError(429, "RATE_LIMITED", "Too many account requests.")),
  });
  router.get("/locations/india/states", (req, res) => sendData(req, res, states));
  router.use([addresses, billing], (_req, res, next) => {
    res.setHeader("Cache-Control", "private, no-store");
    next();
  }, limiter, requireAuth(auth), requireRole("CUSTOMER", "BUSINESS_CUSTOMER"), (req, res, next) => {
    const expected = req.get("X-VEYON-Account");
    if (expected && expected !== owner(res)) return next(new ApiError(409, "ACCOUNT_CHANGED", "Your signed-in customer account changed."));
    if (req.method === "GET" || req.method === "HEAD") return next();
    return requireCsrf(req, res, next);
  });

  router.get(addresses, async (req, res) => sendData(req, res, (
    await db().customerAddress.findMany({ where: { customerId: owner(res) }, orderBy: [{ defaultDelivery: "desc" }, { createdAt: "asc" }, { id: "asc" }] })
  ).map(withoutOwner)));
  router.get(addresses + "/:id", async (req, res) => {
    const row = await ownedAddress(db(), owner(res), id(req.params.id));
    if (!row) throw missing();
    sendData(req, res, withoutOwner(row));
  });
  router.post(addresses, async (req, res) =>
    sendData(req, res.status(201), withoutOwner(await saveAddress(db(), owner(res), parse(addressInput, req.body)))));
  router.patch(addresses + "/:id", async (req, res) =>
    sendData(req, res, withoutOwner(await saveAddress(db(), owner(res), parse(addressPatch, req.body), id(req.params.id)))));
  router.delete(addresses + "/:id", async (req, res) =>
    sendData(req, res, await deleteAddress(db(), owner(res), id(req.params.id))));
  for (const [path, field] of [["default-delivery", "defaultDelivery"], ["default-billing", "defaultBilling"]] as const) {
    router.patch(addresses + "/:id/" + path, async (req, res) =>
      sendData(req, res, withoutOwner(await saveAddress(db(), owner(res), { [field]: true }, id(req.params.id)))));
  }

  router.post(billing + "/validate-gstin", (req, res) => {
    const data = parse(gstinRequest, req.body);
    const message = gstinError(data.gstin, data.stateCode);
    sendData(req, res, {
      formatValid: !message, governmentVerified: false, verification: "FORMAT_ONLY",
      stateCode: message ? null : data.gstin.slice(0, 2), message: message ?? "Format validated. Government registration verification was not performed.",
    });
  });
  router.get(billing, async (req, res) => sendData(req, res, (
    await db().businessBillingProfile.findMany({ where: { customerId: owner(res) }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }, { id: "asc" }] })
  ).map(withoutOwner)));
  router.get(billing + "/:id", async (req, res) => {
    const row = await ownedBusiness(db(), owner(res), id(req.params.id));
    if (!row) throw missing();
    sendData(req, res, withoutOwner(row));
  });
  router.post(billing, async (req, res) =>
    sendData(req, res.status(201), withoutOwner(await saveBusiness(db(), owner(res), parse(businessInput, req.body)))));
  router.patch(billing + "/:id", async (req, res) =>
    sendData(req, res, withoutOwner(await saveBusiness(db(), owner(res), parse(businessPatch, req.body), id(req.params.id)))));
  router.patch(billing + "/:id/default", async (req, res) =>
    sendData(req, res, withoutOwner(await saveBusiness(db(), owner(res), { isDefault: true }, id(req.params.id)))));
  router.delete(billing + "/:id", async (req, res) =>
    sendData(req, res, await deleteBusiness(db(), owner(res), id(req.params.id))));
  return router;
}
