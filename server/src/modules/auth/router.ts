import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import type { PrismaClient } from "../../generated/prisma/client";
import { authenticateRequest, getIdentity, requireAuth, requireCsrf } from "../../middleware/auth";
import { ApiError, sendData, sendError } from "../../utils/response";
import { authConfig } from "./config";
import {
  clearSession, discardGoogleAttempt, readAccess, readGoogleAttempt, REFRESH_COOKIE, setGoogleAttempt, setSession,
} from "./cookies";
import { equalSecret, randomToken, verifyPassword } from "./crypto";
import type { AuthMailer, GoogleProvider } from "./providers";
import { callbackQuery, emailBody, googleQuery, linkBody, loginBody, registerBody, resetBody, safeDestination, tokenBody } from "./schemas";
import { authService, isStaff, publicUser, unauthenticated } from "./service";

export interface AuthDependencies {
  database?: PrismaClient;
  google?: GoogleProvider;
  mailer?: AuthMailer;
}

function limited(limit: number) {
  return rateLimit({
    windowMs: 15 * 60_000, limit, standardHeaders: "draft-8", legacyHeaders: false,
    handler: (req, res) => sendError(req, res, new ApiError(429, "RATE_LIMITED", "Too many attempts. Try again later.")),
  });
}

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    const field = result.error.issues[0]?.path[0];
    throw new ApiError(400, "INVALID_REQUEST", typeof field === "string"
      ? "Check the " + ({ fullName: "full name", confirmPassword: "password confirmation", acceptTerms: "terms acceptance" }[field] ?? field) + " field"
      : "Check the submitted information");
  }
  return result.data;
}

export function authRouter(deps: AuthDependencies, service = authService(deps.database, deps.mailer)) {
  const router = Router();
  const auth = requireAuth(service);
  const emailLimit = limited(20);
  const credentialLimit = limited(30);
  const oauthLimit = limited(40);
  router.use((req, res, next) => {
    res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
    if (req.method === "POST") return requireCsrf(req, res, next);
    next();
  });

  const featureUnavailable = () => new ApiError(503, "GOOGLE_UNAVAILABLE", "Google sign-in is not configured");
  const clientRedirect = (path: string) => new URL(path, authConfig.origin).href;
  const accept = { accepted: true };
  router.get("/options", (req, res) => sendData(req, res, {
    google: Boolean(deps.google && deps.database),
    email: Boolean(deps.mailer && deps.database),
  }));

  router.post("/register", emailLimit, async (req, res) => {
    await service.register(parse(registerBody, req.body));
    res.status(202);
    sendData(req, res, accept);
  });
  router.post("/login", credentialLimit, async (req, res) => {
    const body = parse(loginBody, req.body);
    const result = await service.login(body.email, body.password, body.rememberMe);
    await service.logout(req.cookies[REFRESH_COOKIE], readAccess(req)?.sid);
    setSession(res, result.session);
    req.log.info({ userId: result.user.id, role: result.user.role }, "Password sign-in succeeded");
    sendData(req, res, publicUser(result.user));
  });
  router.get("/me", auth, (req, res) => sendData(req, res, publicUser(getIdentity(res).user)));

  // Server-rendered route guards can validate the refresh credential without rotating it.
  router.get("/session", async (req, res) => {
    const identity = await authenticateRequest(req, service) ?? await service.fromRefresh(req.cookies[REFRESH_COOKIE]);
    if (!identity) throw unauthenticated();
    sendData(req, res, publicUser(identity.user));
  });
  router.post("/refresh", limited(60), async (req, res) => {
    const { user, session } = await service.rotate(req.cookies[REFRESH_COOKIE]);
    setSession(res, session);
    sendData(req, res, publicUser(user));
  });
  router.post("/logout", async (req, res) => {
    await service.logout(req.cookies[REFRESH_COOKIE], readAccess(req)?.sid);
    clearSession(res);
    sendData(req, res, { signedOut: true });
  });
  router.post("/forgot-password", emailLimit, async (req, res) => {
    await service.requestEmail(parse(emailBody, req.body).email, "PASSWORD_RESET");
    res.status(202);
    sendData(req, res, accept);
  });
  router.post("/resend-verification", emailLimit, async (req, res) => {
    await service.requestEmail(parse(emailBody, req.body).email, "EMAIL_VERIFICATION");
    res.status(202);
    sendData(req, res, accept);
  });
  router.post("/verify-email", credentialLimit, async (req, res) => {
    await service.consumeToken(parse(tokenBody, req.body).token, "EMAIL_VERIFICATION");
    sendData(req, res, { verified: true });
  });
  router.post("/reset-password", credentialLimit, async (req, res) => {
    const body = parse(resetBody, req.body);
    await service.consumeToken(body.token, "PASSWORD_RESET", body.password);
    clearSession(res);
    sendData(req, res, { reset: true });
  });

  function authorize(google: GoogleProvider, next: string, proof?: { uid: string; sid: string }) {
    const attempt = { state: randomToken(), verifier: randomToken(), nonce: randomToken(), next, ...proof };
    return { attempt, url: google.authorize(attempt.state, attempt.verifier, attempt.nonce) };
  }

  router.get("/google", oauthLimit, (req, res) => {
    if (!deps.google || !deps.database) return res.redirect(303, clientRedirect("/login?google=unavailable"));
    const { next } = parse(googleQuery, req.query);
    const { attempt, url } = authorize(deps.google, safeDestination(next));
    setGoogleAttempt(res, attempt);
    res.redirect(303, url);
  });
  router.post("/google/link", auth, credentialLimit, async (req, res) => {
    if (!deps.google) throw featureUnavailable();
    const { user, sessionId } = getIdentity(res);
    const { password } = parse(linkBody, req.body);
    if (isStaff(user.role) || !await verifyPassword(password, user.passwordHash)) {
      throw new ApiError(403, "LINK_PROOF_REQUIRED", "Confirm your current customer account password");
    }
    const { attempt, url } = authorize(deps.google, "/account", { uid: user.id, sid: sessionId });
    setGoogleAttempt(res, attempt);
    sendData(req, res, { url });
  });

  router.get("/google/callback", oauthLimit, async (req, res) => {
    const redirectFailure = (reason: string, linking = false) =>
      res.redirect(303, clientRedirect((linking ? "/account" : "/login") + "?google=" + reason));
    if (!deps.google || !deps.database) return redirectFailure("unavailable");
    const attempt = readGoogleAttempt(req);
    const callback = callbackQuery.safeParse(req.query);
    if (!attempt || !callback.success || !equalSecret(attempt.state, callback.data.state)) {
      return redirectFailure("invalid");
    }
    discardGoogleAttempt(res);
    if (!callback.data.code || callback.data.error) return redirectFailure("cancelled", Boolean(attempt.uid));
    try {
      const googleIdentity = await deps.google.exchange(callback.data.code, attempt.verifier, attempt.nonce);
      if (attempt.uid) {
        const proof = await authenticateRequest(req, service) ?? await service.fromRefresh(req.cookies[REFRESH_COOKIE]);
        if (!proof || proof.user.id !== attempt.uid || proof.sessionId !== attempt.sid) return redirectFailure("invalid", true);
        await service.linkGoogle(proof, googleIdentity);
        req.log.info({ userId: proof.user.id }, "Google account linked");
        return res.redirect(303, clientRedirect("/account?google=linked"));
      }
      const result = await service.googleLogin(googleIdentity);
      await service.logout(req.cookies[REFRESH_COOKIE], readAccess(req)?.sid);
      setSession(res, result.session);
      req.log.info({ userId: result.user.id }, "Google sign-in succeeded");
      return res.redirect(303, clientRedirect(safeDestination(attempt.next)));
    } catch (error) {
      if (error instanceof ApiError && error.code === "GOOGLE_LINK_REQUIRED") return redirectFailure("link-required");
      req.log.warn("Google authentication was rejected");
      return redirectFailure("failed", Boolean(attempt.uid));
    }
  });
  return router;
}
