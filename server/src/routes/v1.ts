import { Router } from "express";
import swaggerUi from "swagger-ui-express";
import { openapi } from "../config/openapi";
import { getIdentity, requireAuth, requireRole } from "../middleware/auth";
import { authRouter, type AuthDependencies } from "../modules/auth/router";
import { authService, publicUser } from "../modules/auth/service";
import { catalogAdminRouter, catalogPublicRouter } from "../modules/catalog/router";
import { brandsAdminRouter, brandsPublicRouter } from "../modules/brands/router";
import { productsAdminRouter, productsPublicRouter } from "../modules/products/router";
import { shoppingRouter } from "../modules/shopping/router";
import { customerAccountRouter } from "../modules/customer-account/router";
import { checkoutRouter } from "../modules/checkout/router";
import { ordersRouter } from "../modules/orders/router";
import { invoicesRouter } from "../modules/invoices/router";
import { statusRouter, type ReadinessProbe } from "../modules/status/router";
import { sendData } from "../utils/response";

export function apiV1(checkDatabase: ReadinessProbe, auth: AuthDependencies) {
  const router = Router();
  router.get("/openapi.json", (_req, res) => res.json(openapi));
  router.use("/docs", swaggerUi.serve, swaggerUi.setup(undefined, {
    swaggerOptions: { url: "/api/v1/openapi.json", validatorUrl: null },
  }));
  const service = authService(auth.database, auth.mailer);
  router.use("/auth", authRouter(auth, service));
  router.use(shoppingRouter(auth.database, service));
  router.use(customerAccountRouter(auth.database, service));
  router.use(checkoutRouter(auth.database, service));
  router.use(invoicesRouter(auth.database, service));
  router.use(ordersRouter(auth.database, service));
  router.get("/admin/session", (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  }, requireAuth(service), requireRole("ADMIN", "SUPER_ADMIN"),
  (req, res) => sendData(req, res, publicUser(getIdentity(res).user)));
  router.use("/admin", requireAuth(service), requireRole("SUPER_ADMIN"), productsAdminRouter(auth.database), brandsAdminRouter(auth.database), catalogAdminRouter(auth.database));
  router.use(productsPublicRouter(auth.database));
  router.use(brandsPublicRouter(auth.database));
  router.use(catalogPublicRouter(auth.database));
  router.use(statusRouter(checkDatabase));
  return router;
}
