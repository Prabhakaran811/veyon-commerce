import { Router } from "express";
import { z } from "zod";
import { validate } from "../../middleware/validate";
import { ApiError, sendData } from "../../utils/response";

export type ReadinessProbe = () => Promise<boolean>;

export function statusRouter(checkDatabase: ReadinessProbe) {
  const router = Router();
  const noQuery = validate("query", z.strictObject({}));
  router.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  router.get("/health", noQuery, (req, res) => sendData(req, res, { status: "ok" }));
  router.get("/ready", noQuery, async (req, res) => {
    const ready = await checkDatabase().catch(() => {
      req.log.warn("Database readiness probe failed");
      return false;
    });
    if (!ready) throw new ApiError(503, "DATABASE_UNAVAILABLE", "Database is unavailable");
    sendData(req, res, { status: "ready" });
  });
  return router;
}
