import { randomUUID } from "node:crypto";
import type { z } from "zod";
import type { PrismaClient, Prisma, SessionAuthMethod, User, VerificationTokenType } from "../../generated/prisma/client";
import { ApiError } from "../../utils/response";
import { logger } from "../../utils/logger";
import { authConfig } from "./config";
import { hashPassword, randomToken, refreshHash, sha256, verifyPassword } from "./crypto";
import type { AuthMailer, GoogleIdentity } from "./providers";
import type { registerBody } from "./schemas";

const invalidCredentials = () => new ApiError(401, "INVALID_CREDENTIALS", "Email or password is incorrect");
const invalidToken = () => new ApiError(400, "INVALID_TOKEN", "This link is invalid or has expired");
export const unauthenticated = () => new ApiError(401, "UNAUTHENTICATED", "Please sign in");
export const isStaff = (role: User["role"]) => role === "ADMIN" || role === "SUPER_ADMIN";

type AccountUser = User & { accounts?: { id: string }[] };

export function publicUser(user: AccountUser) {
  return {
    id: user.id, fullName: user.fullName, email: user.email, phone: user.phone,
    profileImageUrl: user.profileImageUrl, emailVerified: Boolean(user.emailVerifiedAt),
    role: user.role, canLinkGoogle: Boolean(user.passwordHash) && !isStaff(user.role) && !user.accounts?.length,
  };
}

function uniqueConflict(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

async function lockUser(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${id}::uuid FOR UPDATE`;
  return tx.user.findUnique({ where: { id } });
}

function eligible(user: User | null): user is User {
  return Boolean(user?.status === "ACTIVE" && user.emailVerifiedAt);
}

function sessionAllowed(user: User, method: SessionAuthMethod) {
  return eligible(user) && (method === "PASSWORD" || !isStaff(user.role));
}

const parseRefresh = (raw: unknown) => typeof raw === "string"
  ? /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.[A-Za-z0-9_-]{43}$/.exec(raw)
  : null;

export type Session = { id: string; userId: string; raw: string; expiresAt: Date; rememberMe: boolean };
export type Identity = { user: AccountUser; sessionId: string };

export function authService(db: PrismaClient | undefined, mailer?: AuthMailer) {
  function database() {
    if (!db) throw new ApiError(503, "AUTH_UNAVAILABLE", "Authentication is temporarily unavailable");
    return db;
  }

  function requireMailer() {
    if (!mailer) throw new ApiError(503, "EMAIL_UNAVAILABLE", "Email authentication is temporarily unavailable");
    return mailer;
  }

  async function sendToken(userId: string, type: VerificationTokenType) {
    const send = requireMailer();
    const raw = randomToken();
    const token = await database().$transaction(async (tx) => {
      const user = await lockUser(tx, userId);
      if (user?.status !== "ACTIVE" || !user.passwordHash ||
          (type === "EMAIL_VERIFICATION" ? user.emailVerifiedAt : !user.emailVerifiedAt)) return;
      const now = new Date();
      const recent = await tx.verificationToken.findFirst({
        where: { userId, tokenType: type, usedAt: null, createdAt: { gt: new Date(now.getTime() - 60_000) } },
      });
      if (recent) return;
      const record = await tx.verificationToken.create({
        data: {
          userId, tokenType: type, tokenHash: sha256(raw),
          expiresAt: new Date(now.getTime() + (type === "EMAIL_VERIFICATION" ? 86400_000 : 1800_000)),
        },
      });
      return { id: record.id, email: user.email };
    });
    if (!token) return;
    try {
      await send(token.email, type, raw);
    } catch {
      logger.warn({ type }, "Authentication email could not be sent");
      await database().verificationToken.updateMany({
        where: { id: token.id, usedAt: null }, data: { usedAt: new Date() },
      });
    }
  }

  async function register(body: z.infer<typeof registerBody>) {
    requireMailer();
    const passwordHash = await hashPassword(body.password);
    const user = await database().user.create({
      data: {
        email: body.email, fullName: body.fullName, phone: body.phone || null,
        passwordHash, role: "CUSTOMER", termsAcceptedAt: new Date(),
      },
    }).catch((error: unknown) => {
      if (uniqueConflict(error)) return null;
      throw error;
    });
    if (user) await sendToken(user.id, "EMAIL_VERIFICATION");
  }

  async function requestEmail(address: string, type: VerificationTokenType) {
    requireMailer();
    const user = await database().user.findUnique({ where: { email: address }, select: { id: true } });
    if (user) await sendToken(user.id, type);
  }

  async function consumeToken(raw: string, type: VerificationTokenType, password?: string) {
    const token = await database().verificationToken.findUnique({ where: { tokenHash: sha256(raw) } });
    if (!token || token.usedAt || token.tokenType !== type || token.expiresAt <= new Date()) throw invalidToken();
    const passwordHash = password ? await hashPassword(password) : undefined;
    await database().$transaction(async (tx) => {
      const user = await lockUser(tx, token.userId);
      if (user?.status !== "ACTIVE" || !user.passwordHash) throw invalidToken();
      const now = new Date();
      const claimed = await tx.verificationToken.updateMany({
        where: { id: token.id, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now },
      });
      if (!claimed.count) throw invalidToken();
      await tx.user.update({
        where: { id: user.id },
        data: passwordHash ? { passwordHash } : { emailVerifiedAt: user.emailVerifiedAt ?? now },
      });
      await tx.verificationToken.updateMany({
        where: { userId: user.id, tokenType: type, usedAt: null }, data: { usedAt: now },
      });
      if (passwordHash) await tx.refreshSession.updateMany({
        where: { userId: user.id, revokedAt: null }, data: { revokedAt: now },
      });
    });
  }

  async function createSession(tx: Prisma.TransactionClient, user: User, rememberMe: boolean, authMethod: SessionAuthMethod) {
    const id = randomUUID();
    const raw = id + "." + randomToken();
    const now = new Date();
    const seconds = rememberMe ? authConfig.refreshSeconds : Math.min(authConfig.refreshSeconds, 86400);
    const expiresAt = new Date(now.getTime() + seconds * 1000);
    await tx.refreshSession.create({
      data: { id, userId: user.id, tokenHash: refreshHash(raw), expiresAt, rememberMe, authMethod },
    });
    await tx.user.update({ where: { id: user.id }, data: { lastLoginAt: now } });
    return { id, raw, userId: user.id, expiresAt, rememberMe };
  }

  async function login(address: string, password: string, rememberMe: boolean) {
    const byEmail = address.includes("@");
    const user = await database().user.findUnique({ where: byEmail ? { email: address } : { username: address } });
    const matches = await verifyPassword(password, user?.passwordHash);
    if (!matches || !user || user.status !== "ACTIVE" || (!byEmail && user.role !== "SUPER_ADMIN")) throw invalidCredentials();
    if (!user.emailVerifiedAt) throw new ApiError(403, "EMAIL_UNVERIFIED", "Verify your email before signing in");
    return database().$transaction(async (tx) => {
      const current = await lockUser(tx, user.id);
      if (!eligible(current) || current.passwordHash !== user.passwordHash ||
          (!byEmail && (current.role !== "SUPER_ADMIN" || current.username !== address))) throw invalidCredentials();
      return { user: current, session: await createSession(tx, current, rememberMe, "PASSWORD") };
    });
  }

  async function currentSession(sessionId: string, userId?: string, tokenHash?: string): Promise<Identity | undefined> {
    if (!db) return;
    const session = await db.refreshSession.findFirst({
      where: { id: sessionId, userId, tokenHash, revokedAt: null, expiresAt: { gt: new Date() } },
      include: { user: { include: { accounts: { select: { id: true } } } } },
    });
    if (session && sessionAllowed(session.user, session.authMethod)) return { user: session.user, sessionId };
  }

  async function fromRefresh(raw: unknown) {
    const parsed = parseRefresh(raw);
    if (parsed) return currentSession(parsed[1], undefined, refreshHash(parsed[0]));
  }

  async function rotate(raw: unknown): Promise<{ user: User; session: Session }> {
    const parsed = parseRefresh(raw);
    if (!parsed) throw unauthenticated();
    const id = parsed[1];
    const oldHash = refreshHash(parsed[0]);
    const newRaw = id + "." + randomToken();
    const result = await database().$transaction(async (tx) => {
      const session = await tx.refreshSession.findUnique({ where: { id }, include: { user: true } });
      const now = new Date();
      if (!session || session.revokedAt || session.expiresAt <= now || !sessionAllowed(session.user, session.authMethod)) return;
      const changed = await tx.refreshSession.updateMany({
        where: { id, tokenHash: oldHash, revokedAt: null, expiresAt: { gt: now } },
        data: { tokenHash: refreshHash(newRaw) },
      });
      if (changed.count) {
        await tx.usedRefreshToken.create({ data: { tokenHash: oldHash, sessionId: id } });
        return { user: session.user, session: { ...session, raw: newRaw } };
      }
      const replay = await tx.usedRefreshToken.findUnique({ where: { tokenHash: oldHash } });
      if (replay?.sessionId === id) {
        await tx.refreshSession.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: now } });
      }
    });
    if (!result) throw unauthenticated();
    return result;
  }

  async function logout(raw: unknown, accessSessionId?: string) {
    if (!db) return;
    const parsed = parseRefresh(raw);
    const previous = parsed ? await db.usedRefreshToken.findUnique({ where: { tokenHash: refreshHash(parsed[0]) } }) : undefined;
    if (parsed && (previous?.sessionId === parsed[1] || accessSessionId === parsed[1])) {
      await db.refreshSession.updateMany({ where: { id: parsed[1], revokedAt: null }, data: { revokedAt: new Date() } });
    } else if (parsed) {
      // Lock the same stable session row as rotate, then recheck the credential after any rotation.
      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "RefreshSession" WHERE "id" = ${parsed[1]}::uuid FOR UPDATE`;
        const oldHash = refreshHash(parsed[0]);
        const used = await tx.usedRefreshToken.findUnique({ where: { tokenHash: oldHash } });
        await tx.refreshSession.updateMany({
          where: { id: parsed[1], revokedAt: null, tokenHash: used?.sessionId === parsed[1] ? undefined : oldHash },
          data: { revokedAt: new Date() },
        });
      });
    } else if (accessSessionId) {
      await db.refreshSession.updateMany({ where: { id: accessSessionId, revokedAt: null }, data: { revokedAt: new Date() } });
    }
  }

  async function googleLogin(identity: GoogleIdentity) {
    const key = { provider: "GOOGLE" as const, providerAccountId: identity.subject };
    const conflict = () => new ApiError(409, "GOOGLE_LINK_REQUIRED", "Sign in with your password to link Google");
    async function attempt(create: boolean) {
      return database().$transaction(async (tx) => {
        const linked = await tx.authAccount.findUnique({ where: { provider_providerAccountId: key } });
        let user: User | null;
        if (linked) {
          user = await lockUser(tx, linked.userId);
        } else {
          if (!create || await tx.user.findUnique({ where: { email: identity.email }, select: { id: true } })) {
            throw conflict();
          }
          user = await tx.user.create({
            data: {
              email: identity.email, fullName: identity.name || "Google customer",
              emailVerifiedAt: new Date(), profileImageUrl: identity.picture,
              role: "CUSTOMER", accounts: { create: key },
            },
          });
        }
        if (!eligible(user) || isStaff(user.role)) throw invalidCredentials();
        return { user, session: await createSession(tx, user, false, "GOOGLE") };
      });
    }
    try {
      return await attempt(true);
    } catch (error) {
      if (uniqueConflict(error)) return attempt(false);
      throw error;
    }
  }

  async function linkGoogle(proof: Identity, identity: GoogleIdentity) {
    const conflict = () => new ApiError(409, "GOOGLE_LINK_CONFLICT", "This Google identity cannot be linked");
    try {
      await database().$transaction(async (tx) => {
        const user = await lockUser(tx, proof.user.id);
        const now = new Date();
        const session = await tx.refreshSession.findFirst({
          where: { id: proof.sessionId, userId: proof.user.id, revokedAt: null, expiresAt: { gt: now } },
        });
        if (!session || !eligible(user) || isStaff(user.role) || user.email !== identity.email ||
            !user.passwordHash || user.passwordHash !== proof.user.passwordHash) throw conflict();
        const account = await tx.authAccount.findUnique({
          where: { userId_provider: { userId: user.id, provider: "GOOGLE" } },
        });
        if (account?.providerAccountId === identity.subject) return;
        if (account) throw conflict();
        await tx.authAccount.create({
          data: { userId: user.id, provider: "GOOGLE", providerAccountId: identity.subject },
        });
      });
    } catch (error) {
      if (uniqueConflict(error)) throw conflict();
      throw error;
    }
  }

  return { register, requestEmail, consumeToken, login, currentSession, fromRefresh, rotate, logout, googleLogin, linkGoogle };
}

export type AuthService = ReturnType<typeof authService>;
