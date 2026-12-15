import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { PrismaClient } from "../src/generated/prisma/client";
import { authConfig } from "../src/modules/auth/config";
import { hashPassword } from "../src/modules/auth/crypto";

vi.hoisted(() => {
  vi.stubEnv("SUPABASE_URL", "https://storage.example.test");
  vi.stubEnv("SUPABASE_STORAGE_KEY", "sb_secret_fixture");
  vi.stubEnv("SUPABASE_BRAND_BUCKET", "brands-test");
});

const target = process.env.AUTH_TEST_DATABASE_URL;
const endpoint = "/api/v1/admin/brands";
const publicPath = "/api/v1/brands";
const csrf = (test: request.Test) => test.set("Origin", authConfig.origin).set("X-VEYON-CSRF", "1");

it("requires authentication for brand administration and image uploads", async () => {
  const app = createApp(async () => false);
  await request(app).get(endpoint).expect(401);
  await csrf(request(app).post(endpoint + "/" + randomUUID() + "/images/logo")).expect(401);
});

describe.skipIf(!target)("Brand APIs with PostgreSQL", () => {
  let db: PrismaClient;
  let app: ReturnType<typeof createApp>;
  beforeAll(() => {
    const url = new URL(target!);
    if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.pathname !== "/veyon_auth_test") {
      throw new Error("Use the disposable, local veyon_auth_test database");
    }
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: target! }) });
    app = createApp(async () => true, { database: db });
  });
  afterAll(async () => { await db?.$disconnect(); });
  async function login(role: "CUSTOMER" | "ADMIN" | "SUPER_ADMIN") {
    const email = randomUUID() + "@example.test";
    const password = randomUUID();
    await db.user.create({ data: { fullName: "Brand Test", email, passwordHash: await hashPassword(password), role, emailVerifiedAt: new Date() } });
    const agent = request.agent(app);
    await csrf(agent.post("/api/v1/auth/login")).send({ email, password }).expect(200);
    return agent;
  }

  it("denies regular users and enforces CSRF", async () => {
    for (const role of ["CUSTOMER", "ADMIN"] as const) {
      const agent = await login(role);
      await agent.get(endpoint).expect(403);
      await csrf(agent.post(endpoint)).send({ name: "Denied" }).expect(403);
    }
    const agent = await login("SUPER_ADMIN");
    await agent.post(endpoint).send({ name: "Denied" }).expect(403);
  });

  it("creates, edits, sorts, filters, features, publishes and deletes independent brands", async () => {
    const agent = await login("SUPER_ADMIN");
    const marker = randomUUID();
    const name = "Automation " + marker;
    const created = (await csrf(agent.post(endpoint)).send({ name }).expect(201)).body.data;
    expect(created).toMatchObject({ name, active: true, featured: false, productCount: 0 });
    const secondary = (await csrf(agent.post(endpoint)).send({ name: "Zeta " + marker, active: false }).expect(201)).body.data;
    await csrf(agent.post(endpoint)).send({ name: name.toUpperCase(), slug: "other-" + marker }).expect(409);
    await csrf(agent.post(endpoint)).send({ name: "Other " + marker, slug: created.slug }).expect(409);
    await csrf(agent.post(endpoint)).send({ name: "Reserved " + marker, slug: "featured" }).expect(400);
    await csrf(agent.patch(endpoint + "/" + created.id)).send({ websiteUrl: "not-a-url" }).expect(400);
    await csrf(agent.patch(endpoint + "/" + created.id)).send({ websiteUrl: "https://user:secret@example.test" }).expect(400);
    await csrf(agent.patch(endpoint + "/" + created.id)).send({ featured: true, country: "India", websiteUrl: "https://example.test" }).expect(200);
    await agent.get(endpoint + "/" + created.id).expect(200);
    const list = await agent.get(endpoint).query({ search: marker, sort: "name-desc", page: 1, limit: 1 }).expect(200);
    expect(list.body.data).toMatchObject({ total: 2, items: [{ id: secondary.id }] });
    const inactive = await agent.get(endpoint).query({ search: marker, status: "inactive", featured: false }).expect(200);
    expect(inactive.body.data.items).toHaveLength(1);
    const alphabetical = await request(app).get(publicPath).query({ search: marker, letter: "A" }).expect(200);
    expect(alphabetical.body.data.items).toMatchObject([{ id: created.id }]);
    const featured = await request(app).get(publicPath + "/featured").query({ search: marker }).expect(200);
    expect(featured.body.data.items).toMatchObject([{ name }]);
    const details = await request(app).get(publicPath + "/" + created.slug).expect(200);
    expect(details.body.data).toMatchObject({ productCount: 0, country: "India" });
    await csrf(agent.patch(endpoint + "/" + created.id + "/status")).send({ active: false }).expect(200);
    await request(app).get(publicPath + "/" + created.slug).expect(404);
    await request(app).get(publicPath + "/INVALID").expect(404);
    const hidden = await request(app).get(publicPath + "/featured").query({ search: marker }).expect(200);
    expect(hidden.body.data.total).toBe(0);
    await csrf(agent.patch(endpoint + "/" + created.id + "/status")).send({ active: true }).expect(200);
    await request(app).get(publicPath + "/" + created.slug).expect(200);
    await csrf(agent.delete(endpoint + "/" + created.id)).expect(200);
    await agent.get(endpoint + "/" + created.id).expect(404);
  });

  it("validates uploads, keeps the prior image on storage failure and cleans up replaced images", async () => {
    const agent = await login("SUPER_ADMIN");
    const created = (await csrf(agent.post(endpoint)).send({ name: "Media " + randomUUID() }).expect(201)).body.data;
    const path = endpoint + "/" + created.id + "/images/logo";
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(null, { status: 200 }));
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+XtrEAAAAASUVORK5CYII=", "base64");
    try {
      await csrf(agent.post(path)).set("Content-Type", "image/png").send(Buffer.alloc(20)).expect(415);
      expect(fetch).not.toHaveBeenCalled();
      const first = (await csrf(agent.post(path)).set("Content-Type", "image/png").send(png).expect(200)).body.data;
      expect(first.logoPath).toMatch(/^brands\/logos\/.*\.png$/);
      fetch.mockImplementationOnce(async () => new Response(null, { status: 502 }));
      await csrf(agent.post(path)).set("Content-Type", "image/png").send(png).expect(502);
      const unchanged = await agent.get(endpoint + "/" + created.id).expect(200);
      expect(unchanged.body.data.logoPath).toBe(first.logoPath);
      const replacement = (await csrf(agent.post(path)).set("Content-Type", "image/png").send(png).expect(200)).body.data;
      expect(replacement.logoPath).not.toBe(first.logoPath);
      expect(fetch.mock.lastCall?.[1]).toMatchObject({ method: "DELETE", body: JSON.stringify({ prefixes: [first.logoPath] }) });
      const removed = await csrf(agent.delete(path)).expect(200);
      expect(removed.body.data.logoPath).toBeNull();
      expect(fetch.mock.lastCall?.[1]).toMatchObject({ method: "DELETE", body: JSON.stringify({ prefixes: [replacement.logoPath] }) });
    } finally {
      fetch.mockRestore();
    }
  });
});
