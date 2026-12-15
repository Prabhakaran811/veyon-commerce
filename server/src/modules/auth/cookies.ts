import type { CookieOptions, Request, Response } from "express";
import { z } from "zod";
import { authConfig } from "./config";
import { readToken, signToken } from "./crypto";
import type { Session } from "./service";

const prefix = authConfig.production ? "__Host-" : "";
export const ACCESS_COOKIE = prefix + "veyon_access";
export const REFRESH_COOKIE = prefix + "veyon_refresh";
export const OAUTH_COOKIE = prefix + "veyon_google";
const options: CookieOptions = { path: "/", httpOnly: true, sameSite: "lax", secure: authConfig.production };
const accessClaims = z.object({ uid: z.uuid(), sid: z.uuid() });
const oauthClaims = z.object({
  state: z.string(), verifier: z.string(), nonce: z.string(), next: z.string(),
  uid: z.uuid().optional(), sid: z.uuid().optional(),
});

export const readAccess = (request: Request) =>
  accessClaims.safeParse(readToken("access", request.cookies[ACCESS_COOKIE])).data;
export const readGoogleAttempt = (request: Request) =>
  oauthClaims.safeParse(readToken("google-state", request.cookies[OAUTH_COOKIE])).data;

export function setGoogleAttempt(response: Response, attempt: z.infer<typeof oauthClaims>) {
  response.cookie(OAUTH_COOKIE, signToken("google-state", attempt, 600), { ...options, maxAge: 600_000 });
}
export function discardGoogleAttempt(response: Response) {
  response.clearCookie(OAUTH_COOKIE, options);
}

export function setSession(response: Response, session: Session) {
  const remaining = Math.max(0, session.expiresAt.getTime() - Date.now());
  const seconds = Math.min(authConfig.accessSeconds, Math.max(1, Math.ceil(remaining / 1000)));
  const token = signToken("access", { uid: session.userId, sid: session.id }, seconds);
  response.cookie(ACCESS_COOKIE, token, { ...options, maxAge: session.rememberMe ? seconds * 1000 : undefined });
  response.cookie(REFRESH_COOKIE, session.raw, { ...options, maxAge: session.rememberMe ? remaining : undefined });
}
export function clearSession(response: Response) {
  response.clearCookie(ACCESS_COOKIE, options);
  response.clearCookie(REFRESH_COOKIE, options);
  discardGoogleAttempt(response);
}
