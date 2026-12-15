import { randomBytes, randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { PrismaClient } from "../src/generated/prisma/client";
import { authConfig } from "../src/modules/auth/config";
import { ACCESS_COOKIE, REFRESH_COOKIE } from "../src/modules/auth/cookies";
import type { AuthMailer, GoogleIdentity, GoogleProvider } from "../src/modules/auth/providers";

const route = "/api/v1/auth";
const testUrl = process.env.AUTH_TEST_DATABASE_URL;
const password = "local test customer passphrase";
const replacement = "renewed test customer passphrase";
const identity = (): GoogleIdentity => ({
  subject: randomUUID(), email: randomUUID() + "@example.test", name: "Google Customer",
  picture: "https://lh3.googleusercontent.com/example",
});
const registration = (email: string) => ({
  email, fullName: "Test Customer", phone: "+91 12345 67890", password, confirmPassword: password, acceptTerms: true,
});
function cookie(response: request.Response, name: string) {
  const raw = response.headers["set-cookie"] as unknown as string[] | undefined;
  const result = raw?.find((header) => header.startsWith(name + "="));
  expect(result).toBeDefined();
  return result!;
}
const pair = (header: string) => header.split(";")[0];
function csrf(test: request.Test) {
  return test.set("Origin", authConfig.origin).set("X-VEYON-CSRF", "1");
}
const post = (app: ReturnType<typeof createApp>, path: string, body?: object) => csrf(request(app).post(route + path)).send(body ?? {});

describe("Authentication boundary", () => {
  const app = createApp(async () => false);
  it("blocks missing CSRF, foreign origins and disallowed CORS", async () => {
    await request(app).post(route + "/login").send({}).expect(403);
    const denied = await request(app).post(route + "/login")
      .set("Origin", "https://other.example").set("X-VEYON-CSRF", "1").send({}).expect(403);
    expect(denied.headers["access-control-allow-origin"]).toBeUndefined();
    const accepted = await request(app).options(route + "/login").set("Origin", authConfig.origin)
      .set("Access-Control-Request-Method", "POST").set("Access-Control-Request-Headers", "content-type,x-veyon-csrf").expect(204);
    expect(accepted.headers["access-control-allow-origin"]).toBe(authConfig.origin);
  });
  it("reports disabled integrations and does not simulate sign-in or mail", async () => {
    const options = await request(app).get(route + "/options").expect(200);
    expect(options.body.data).toEqual({ google: false, email: false });
    await request(app).get(route + "/google").expect(303).expect("Location", authConfig.origin + "/login?google=unavailable");
    await post(app, "/register", registration("test@example.test")).expect(503);
    await request(app).get("/api/v1/admin/session").expect(401);
  });
  it("rejects public role fields", async () => {
    const response = await post(app, "/register", { ...registration("test@example.test"), role: "ADMIN" }).expect(400);
    expect(response.body.error.code).toBe("INVALID_REQUEST");
  });
  it("rate limits repeated password login attempts", async () => {
    const limitedApp = createApp(async () => false);
    for (let attempt = 0; attempt < 30; attempt++) await post(limitedApp, "/login").expect(400);
    await post(limitedApp, "/login").expect(429);
  });
});

describe.skipIf(!testUrl)("Authentication against disposable PostgreSQL", () => {
  let db: PrismaClient;
  let app: ReturnType<typeof createApp>;
  const sendMail = vi.fn<AuthMailer>();
  const exchange = vi.fn<GoogleProvider["exchange"]>();
  const google: GoogleProvider = {
    authorize(state, verifier, nonce) {
      expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(nonce).toMatch(/^[A-Za-z0-9_-]{43}$/);
      return "https://accounts.google.com/o/oauth2/v2/auth?state=" + state;
    },
    exchange,
  };

  beforeAll(() => {
    const url = new URL(testUrl!);
    if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.pathname !== "/veyon_auth_test") {
      throw new Error("AUTH_TEST_DATABASE_URL must point to a disposable local veyon_auth_test database");
    }
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: testUrl! }) });
  });
  beforeEach(() => {
    sendMail.mockReset().mockResolvedValue(undefined);
    exchange.mockReset();
    app = createApp(async () => true, { database: db, google, mailer: sendMail });
  });
  afterAll(async () => { await db?.$disconnect(); });

  async function customer(email = identity().email) {
    await post(app, "/register", registration(email)).expect(202);
    const token = sendMail.mock.lastCall![2];
    await post(app, "/verify-email", { token }).expect(200);
    return email;
  }

  async function startGoogle(agent: ReturnType<typeof request.agent>, next?: string) {
    const response = await agent.get(route + "/google").query(next ? { next } : {}).expect(303);
    return new URL(response.headers.location).searchParams.get("state")!;
  }

  it("registers and verifies a normalized customer, and suppresses duplicate registration", async () => {
    const address = identity().email;
    const first = await post(app, "/register", registration(" " + address.toUpperCase() + " ")).expect(202);
    const second = await post(app, "/register", registration(address)).expect(202);
    expect(first.body.data).toEqual(second.body.data);
    expect(sendMail).toHaveBeenCalledTimes(1);
    const record = await db.user.findUniqueOrThrow({ where: { email: address } });
    expect(record).toMatchObject({ role: "CUSTOMER", emailVerifiedAt: null });
    expect(record.termsAcceptedAt).toBeInstanceOf(Date);
    expect(record.passwordHash).toMatch(/^\$argon2id\$/);
    const token = sendMail.mock.lastCall![2];
    const tokenRow = await db.verificationToken.findFirstOrThrow({ where: { userId: record.id } });
    expect(tokenRow.tokenHash).not.toBe(token);
    await post(app, "/verify-email", { token }).expect(200);
    await post(app, "/verify-email", { token }).expect(400);
  });

  it("authenticates a verified password, rejects invalid credentials generically, and protects staff APIs", async () => {
    const email = await customer();
    const known = await post(app, "/login", { email, password: "wrong" }).expect(401);
    const unknown = await post(app, "/login", { email: identity().email, password }).expect(401);
    expect(known.body.error).toEqual(unknown.body.error);
    const agent = request.agent(app);
    const signedIn = await csrf(agent.post(route + "/login")).send({ email, password, rememberMe: true }).expect(200);
    expect(cookie(signedIn, REFRESH_COOKIE)).toMatch(/Max-Age=.*HttpOnly.*SameSite=Lax/i);
    expect(signedIn.body.data).toMatchObject({ email, role: "CUSTOMER", emailVerified: true });
    await agent.get(route + "/me").expect(200);
    await agent.get("/api/v1/admin/session").expect(403);
    await db.user.update({ where: { email }, data: { role: "ADMIN" } });
    await agent.get("/api/v1/admin/session").expect(200);
  });

  it("blocks unverified, disabled and suspended users", async () => {
    const email = identity().email;
    await post(app, "/register", registration(email)).expect(202);
    await post(app, "/login", { email, password }).expect(403);
    await post(app, "/verify-email", { token: sendMail.mock.lastCall![2] }).expect(200);
    const response = await post(app, "/login", { email, password }).expect(200);
    expect(cookie(response, REFRESH_COOKIE)).not.toContain("Max-Age");
    const credentials = [pair(cookie(response, ACCESS_COOKIE)), pair(cookie(response, REFRESH_COOKIE))].join("; ");
    for (const status of ["DISABLED", "SUSPENDED"] as const) {
      await db.user.update({ where: { email }, data: { status } });
      await post(app, "/login", { email, password }).expect(401);
      await request(app).get(route + "/me").set("Cookie", credentials).expect(401);
      await post(app, "/refresh").set("Cookie", credentials).expect(401);
    }
  });

  it("allows a Super Admin username to sign in and denies it after demotion", async () => {
    const email = await customer();
    const username = "ops-" + randomUUID();
    await db.user.update({ where: { email }, data: { role: "SUPER_ADMIN", username } });
    const session = await post(app, "/login", { email: username.toUpperCase(), password }).expect(200);
    expect(session.body.data.role).toBe("SUPER_ADMIN");
    await db.user.update({ where: { email }, data: { role: "CUSTOMER" } });
    await post(app, "/login", { email: username, password }).expect(401);
    await post(app, "/login", { email, password }).expect(200);
  });

  it("rotates refresh credentials and revokes the family on replay", async () => {
    const email = await customer();
    const login = await post(app, "/login", { email, password }).expect(200);
    const old = pair(cookie(login, REFRESH_COOKIE));
    const rotated = await post(app, "/refresh").set("Cookie", old).expect(200);
    const current = pair(cookie(rotated, REFRESH_COOKIE));
    expect(current).not.toBe(old);
    await post(app, "/refresh").set("Cookie", old).expect(401);
    await post(app, "/refresh").set("Cookie", current).expect(401);
    await request(app).get(route + "/me").set("Cookie", pair(cookie(rotated, ACCESS_COOKIE))).expect(401);
  });

  it("revokes the current session on logout", async () => {
    const email = await customer();
    const login = await post(app, "/login", { email, password }).expect(200);
    const credentials = [pair(cookie(login, ACCESS_COOKIE)), pair(cookie(login, REFRESH_COOKIE))].join("; ");
    const logout = await post(app, "/logout").set("Cookie", credentials).expect(200);
    expect(cookie(logout, REFRESH_COOKIE)).toMatch(/Expires=Thu, 01 Jan 1970/);
    await request(app).get(route + "/me").set("Cookie", credentials).expect(401);
    await post(app, "/refresh").set("Cookie", credentials).expect(401);
  });

  it("rejects expired and reused reset tokens and invalidates prior credentials", async () => {
    const email = await customer();
    const old = await post(app, "/login", { email, password }).expect(200);
    await post(app, "/forgot-password", { email }).expect(202);
    const expired = sendMail.mock.lastCall![2];
    const user = await db.user.findUniqueOrThrow({ where: { email } });
    await db.verificationToken.updateMany({
      where: { userId: user.id, tokenType: "PASSWORD_RESET" },
      data: { expiresAt: new Date(Date.now() - 1000), createdAt: new Date(Date.now() - 120_000) },
    });
    const body = { password: replacement, confirmPassword: replacement };
    await post(app, "/reset-password", { ...body, token: expired }).expect(400);
    await post(app, "/forgot-password", { email }).expect(202);
    const token = sendMail.mock.lastCall![2];
    expect(token).not.toBe(expired);
    await post(app, "/reset-password", { ...body, token }).expect(200);
    await post(app, "/reset-password", { ...body, token }).expect(400);
    await post(app, "/refresh").set("Cookie", pair(cookie(old, REFRESH_COOKIE))).expect(401);
    await post(app, "/login", { email, password }).expect(401);
    await post(app, "/login", { email, password: replacement }).expect(200);
  });

  it("creates one verified customer for concurrent Google callbacks and reuses the stable Google subject", async () => {
    const profile = identity();
    exchange.mockResolvedValue(profile);
    const first = request.agent(app);
    const second = request.agent(app);
    const [stateA, stateB] = await Promise.all([startGoogle(first, "//outside.example"), startGoogle(second)]);
    await Promise.all([
      first.get(route + "/google/callback").query({ state: stateA, code: "first" }).expect(303)
        .expect("Location", authConfig.origin + "/account"),
      second.get(route + "/google/callback").query({ state: stateB, code: "second" }).expect(303)
        .expect("Location", authConfig.origin + "/account"),
    ]);
    const record = await db.user.findUniqueOrThrow({ where: { email: profile.email } });
    expect(record).toMatchObject({ role: "CUSTOMER", passwordHash: null, profileImageUrl: profile.picture });
    expect(record.emailVerifiedAt).toBeInstanceOf(Date);
    expect(await db.authAccount.count({ where: { providerAccountId: profile.subject } })).toBe(1);
    exchange.mockResolvedValue({ ...profile, email: identity().email });
    const returning = request.agent(app);
    const state = await startGoogle(returning, "/products");
    await returning.get(route + "/google/callback").query({ state, code: "returning" }).expect(303)
      .expect("Location", authConfig.origin + "/products");
    expect((await returning.get(route + "/me").expect(200)).body.data.id).toBe(record.id);
  });

  it("rejects mismatched OAuth state and invalid identity tokens", async () => {
    const agent = request.agent(app);
    const state = await startGoogle(agent);
    await agent.get(route + "/google/callback").query({ state: randomBytes(32).toString("base64url"), code: "invalid" })
      .expect(303).expect("Location", authConfig.origin + "/login?google=invalid");
    expect(exchange).not.toHaveBeenCalled();
    exchange.mockRejectedValue(new Error("Invalid token signature"));
    await agent.get(route + "/google/callback").query({ state, code: "invalid" })
      .expect(303).expect("Location", authConfig.origin + "/login?google=failed");
    await agent.get(route + "/me").expect(401);
  });

  it("does not elevate an existing Google session when an account is promoted to staff", async () => {
    const profile = identity();
    exchange.mockResolvedValue(profile);
    const agent = request.agent(app);
    const state = await startGoogle(agent);
    await agent.get(route + "/google/callback").query({ state, code: "customer" }).expect(303)
      .expect("Location", authConfig.origin + "/account");
    await agent.get("/api/v1/admin/session").expect(403);
    await db.user.update({ where: { email: profile.email }, data: { role: "ADMIN" } });
    await agent.get(route + "/me").expect(401);
    await agent.get("/api/v1/admin/session").expect(401);
    await csrf(agent.post(route + "/refresh")).send({}).expect(401);
    const staffState = await startGoogle(agent);
    await agent.get(route + "/google/callback").query({ state: staffState, code: "staff" }).expect(303)
      .expect("Location", authConfig.origin + "/login?google=failed");
  });

  it("requires a signed-in customer and their password before linking matching Google identity", async () => {
    const profile = identity();
    await customer(profile.email);
    exchange.mockResolvedValue(profile);
    const agent = request.agent(app);
    const state = await startGoogle(agent);
    await agent.get(route + "/google/callback").query({ state, code: "collision" }).expect(303)
      .expect("Location", authConfig.origin + "/login?google=link-required");
    expect(await db.authAccount.count({ where: { providerAccountId: profile.subject } })).toBe(0);
    await csrf(agent.post(route + "/google/link")).send({ password }).expect(401);
    await csrf(agent.post(route + "/login")).send({ email: profile.email, password }).expect(200);
    await csrf(agent.post(route + "/google/link")).send({ password: "incorrect" }).expect(403);
    const begin = () => csrf(agent.post(route + "/google/link")).send({ password }).expect(200);
    const mismatch = await begin();
    exchange.mockResolvedValueOnce({ ...profile, email: identity().email });
    await agent.get(route + "/google/callback").query({
      state: new URL(mismatch.body.data.url).searchParams.get("state"), code: "wrong-google-account",
    }).expect(303).expect("Location", authConfig.origin + "/account?google=failed");
    const verified = await begin();
    await agent.get(route + "/google/callback").query({
      state: new URL(verified.body.data.url).searchParams.get("state"), code: "matching-google-account",
    }).expect(303).expect("Location", authConfig.origin + "/account?google=linked");
    expect(await db.authAccount.count({ where: { providerAccountId: profile.subject } })).toBe(1);
  });
});
