import { randomUUID } from "node:crypto";
import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import { env } from "./config/env";
import { handleError, notFound } from "./middleware/errors";
import type { AuthDependencies } from "./modules/auth/router";
import type { ReadinessProbe } from "./modules/status/router";
import { apiV1 } from "./routes/v1";
import { logger } from "./utils/logger";
import { ApiError, sendError } from "./utils/response";

export function createApp(checkDatabase: ReadinessProbe, auth: AuthDependencies = {}) {
  const app = express();
  app.disable("x-powered-by");
  app.use(pinoHttp({
    logger,
    genReqId: (_req, res) => {
      const id = randomUUID();
      res.setHeader("X-Request-ID", id);
      return id;
    },
    serializers: {
      req: (req) => ({ id: req.id, method: req.method, path: req.url?.split("?")[0] }),
    },
  }));
  app.use(helmet({
    contentSecurityPolicy: { directives: { upgradeInsecureRequests: env.NODE_ENV === "production" ? [] : null } },
  }));
  app.use(cors({
    origin: (origin, done) => done(null, origin === env.CLIENT_URL),
    credentials: true,
    exposedHeaders: ["X-Request-ID"],
  }));
  app.use(rateLimit({
    windowMs: 60_000,
    limit: 120,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (req, res) => sendError(req, res, new ApiError(429, "RATE_LIMITED", "Too many requests")),
  }));
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());
  app.use("/api/v1", apiV1(checkDatabase, auth));
  app.use(notFound);
  app.use(handleError);
  return app;
}
