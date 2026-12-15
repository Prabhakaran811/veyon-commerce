import { Router, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import type { PrismaClient } from "../../generated/prisma/client";
import { getIdentity, requireAuth, requireCsrf, requireRole } from "../../middleware/auth";
import { ApiError, sendData, sendError } from "../../utils/response";
import type { AuthService } from "../auth/service";
import { parse } from "../customer-account/service";
import { stateCode } from "../customer-account/validation";
import { amount, shippingOptions } from "./pricing";
import { changeSettings, createCheckout, getCheckout, readSettings, updateCheckout } from "./service";
import {
  addressSelection, billingSelection, createInput, extraInput, methodInput, paymentInput, paymentType,
  quantity, revision, settingsInput, uuid, version, zoneInput,
} from "./validation";

export function checkoutRouter(database: PrismaClient | undefined, auth: AuthService) {
  const router = Router();
  const db = () => {
    if (!database) throw new ApiError(503, "CHECKOUT_UNAVAILABLE", "Checkout is unavailable.");
    return database;
  };
  const owner = (res: Response) => getIdentity(res).user.id;
  const noStore = (_req: Request, res: Response, next: () => void) => { res.setHeader("Cache-Control", "private, no-store"); next(); };
  const authGuard = requireAuth(auth);
  const limiter = rateLimit({
    windowMs: 60_000, limit: 80, standardHeaders: "draft-8", legacyHeaders: false,
    handler: (req, res) => sendError(req, res, new ApiError(429, "RATE_LIMITED", "Too many checkout requests.")),
  });
  const csrf = (req: Request, res: Response, next: (error?: unknown) => void) => {
    const expected = req.get("X-VEYON-Account");
    if (expected && expected !== owner(res)) return next(new ApiError(409, "ACCOUNT_CHANGED", "Your signed-in account changed."));
    if (req.method === "GET" || req.method === "HEAD") return next();
    return requireCsrf(req, res, next);
  };
  const path = "/checkout/sessions";
  const locationInput = z.object({ pinCode: z.string().regex(/^[1-9]\d{5}$/), stateCode }).strict();
  async function checkDelivery(location: z.output<typeof locationInput>) {
    const { value } = await readSettings(db());
    const policy = { ...value, methods: value.methods.map(method => ({ ...method, minimum: "0", maximum: null })) };
    return shippingOptions(policy, location, amount()).filter(method => !method.pickup)
      .map(({ name, dispatch, delivery }) => ({ name, dispatch, delivery }));
  }
  router.get("/shipping/check-serviceability", noStore, limiter, async (req, res) => {
    const methods = await checkDelivery(parse(locationInput, req.query));
    sendData(req, res, { serviceable: methods.length > 0, methods });
  });
  router.use(["/checkout", "/shipping"], noStore, limiter, authGuard, requireRole("CUSTOMER", "BUSINESS_CUSTOMER"), csrf);
  router.post(path, async (req, res) => sendData(req, res.status(201), await createCheckout(db(), owner(res), parse(createInput, req.body))));
  const read = (req: Request, res: Response) => getCheckout(db(), owner(res), parse(uuid, req.params.id));
  router.get(path + "/:id", async (req, res) => sendData(req, res, await read(req, res)));
  router.get(path + "/:id/summary", async (req, res) => {
    const { summary, problems, revision, priceChanged, status } = await read(req, res);
    sendData(req, res, { summary, problems, revision, priceChanged, status });
  });
  router.get(path + "/:id/shipping-methods", async (req, res) => sendData(req, res, (await read(req, res)).available));
  router.post(path + "/:id/validate", async (req, res) => sendData(req, res, await read(req, res)));
  type Update = Parameters<typeof updateCheckout>[4];
  function mutate<T>(method: "patch" | "post", suffix: string, input: z.ZodType<T>, update: (data: T) => Update) {
    router[method](path + "/:id/" + suffix, async (req, res) => {
      const data = parse(z.object({ version, value: input }).strict(), req.body);
      sendData(req, res, await updateCheckout(db(), owner(res), parse(uuid, req.params.id), data.version, update(data.value)));
    });
  }
  mutate("patch", "address", addressSelection, delivery => ({ details: delivery }));
  mutate("patch", "billing", billingSelection, billing => ({ details: { billing } }));
  mutate("patch", "items", z.object({ quantity }).strict(), item => item);
  mutate("patch", "shipping", z.object({ shippingId: uuid }).strict(), shipping => ({ details: shipping }));
  mutate("patch", "payment-preference", z.object({ payment: paymentType.nullable() }).strict(), ({ payment }) =>
    ({ details: { payment: payment ?? undefined } }));
  mutate("patch", "additional-information", extraInput, extra => ({ details: { extra } }));
  mutate("post", "review", z.object({ revision, acceptChanges: z.boolean() }).strict(), review => ({ review }));
  mutate("post", "cancel", z.null(), () => ({ cancel: true }));
  router.post("/shipping/check-serviceability", async (req, res) => {
    const location = parse(locationInput, req.body);
    const { value } = await readSettings(db());
    // Serviceability describes where an active zone can deliver, independently of subtotal.
    const policy = { ...value, methods: value.methods.map(x => ({ ...x, minimum: "0", maximum: null })) };
    sendData(req, res, { serviceable: shippingOptions(policy, location, amount()).length > 0 });
  });
  router.post("/shipping/calculate", async (req, res) => {
    const { sessionId } = parse(z.object({ sessionId: uuid }).strict(), req.body);
    const checkout = await getCheckout(db(), owner(res), sessionId);
    sendData(req, res, { methods: checkout.available, method: checkout.shipping, shippingTax: checkout.summary.shippingTax });
  });

  const admin = ["/admin/commerce-settings", "/admin/shipping-zones", "/admin/shipping-methods", "/admin/payment-methods"];
  router.use(admin, noStore, limiter, authGuard, requireRole("SUPER_ADMIN"), csrf);
  router.get(admin[0], async (req, res) => sendData(req, res, await readSettings(db())));
  const adminVersion = z.number().int().nonnegative();
  router.patch(admin[0], async (req, res) => {
    const { version, value } = parse(z.object({ version: adminVersion, value: settingsInput }).strict(), req.body);
    const result = await changeSettings(db(), owner(res), version, () => value);
    req.log.info({ actor: owner(res), revision: result.version }, "Commerce configuration updated");
    sendData(req, res, result);
  });
  for (const [endpoint, field, schema] of [[admin[1], "zones", zoneInput], [admin[2], "methods", methodInput], [admin[3], "payments", paymentInput]] as const) {
    type Rule = { id?: string; type?: string };
    const ruleKey = (row: Rule) => row.id ?? row.type;
    const ruleNotFound = () => new ApiError(404, "COMMERCE_RULE_NOT_FOUND", "Commerce rule was not found.");
    router.get(endpoint, async (req, res) => {
      const result = await readSettings(db());
      sendData(req, res, { items: result.value[field], version: result.version });
    });
    router.get(endpoint + "/:id", async (req, res) => {
      const result = await readSettings(db());
      const rule = result.value[field].find(row => ruleKey(row as Rule) === req.params.id);
      if (!rule) throw ruleNotFound();
      sendData(req, res, { value: rule, version: result.version });
    });
    function write(method: "post" | "patch" | "delete") {
      router[method](endpoint + (method === "post" ? "" : "/:id"), async (req, res) => {
        const input = parse(z.object({ version: adminVersion, value: method === "delete" ? z.null().optional() : schema }).strict(), req.body);
        const result = await changeSettings(db(), owner(res), input.version, settings => {
          const rules = settings[field];
          const key = method === "post" ? ruleKey(input.value as Rule) : req.params.id;
          const existing = rules.some(row => ruleKey(row as Rule) === key);
          if (!existing && method !== "post" && field !== "payments") throw ruleNotFound();
          if (method !== "delete" && ruleKey(input.value as Rule) !== key) throw new ApiError(400, "INVALID_COMMERCE_RULE", "Rule identifier must match its URL.");
          if (existing && method === "post") throw new ApiError(409, "COMMERCE_RULE_EXISTS", "This rule already exists.");
          return { ...settings, [field]: [...rules.filter(row => ruleKey(row as Rule) !== key), ...(method === "delete" ? [] : [input.value])] };
        });
        req.log.info({ actor: owner(res), revision: result.version, field, method }, "Commerce rule updated");
        sendData(req, res, result);
      });
    }
    write("patch");
    if (field !== "payments") { write("post"); write("delete"); }
  }
  return router;
}
