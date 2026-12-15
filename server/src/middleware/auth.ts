import type { Request, RequestHandler, Response } from "express";
import type { UserRole } from "../generated/prisma/client";
import { authConfig } from "../modules/auth/config";
import { readAccess } from "../modules/auth/cookies";
import { type AuthService, type Identity, unauthenticated } from "../modules/auth/service";
import { ApiError } from "../utils/response";

export async function authenticateRequest(req: Request, service: AuthService) {
  const claims = readAccess(req);
  return claims && service.currentSession(claims.sid, claims.uid);
}

export function requireAuth(service: AuthService): RequestHandler {
  return async (req, res, next) => {
    const identity = await authenticateRequest(req, service);
    if (!identity) throw unauthenticated();
    res.locals.identity = identity;
    next();
  };
}

export function getIdentity(res: Response): Identity {
  return res.locals.identity as Identity;
}

export function requireRole(...roles: UserRole[]): RequestHandler {
  return (_req, res, next) => {
    if (!res.locals.identity) return next(unauthenticated());
    if (!roles.includes(getIdentity(res).user.role)) {
      return next(new ApiError(403, "FORBIDDEN", "You do not have access to this resource"));
    }
    next();
  };
}

export const requireCsrf: RequestHandler = (req, _res, next) => {
  if (req.get("Origin") !== authConfig.origin || req.get("X-VEYON-CSRF") !== "1") {
    return next(new ApiError(403, "CSRF_REJECTED", "Request origin could not be verified"));
  }
  next();
};
