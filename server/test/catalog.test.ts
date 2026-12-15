import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { PrismaClient } from "../src/generated/prisma/client";
import { authConfig } from "../src/modules/auth/config";
import { hashPassword } from "../src/modules/auth/crypto";

const url = process.env.AUTH_TEST_DATABASE_URL;
const admin = "/api/v1/admin";
const publicPath = "/api/v1/categories";
const csrf = (test: request.Test) => test.set("Origin", authConfig.origin).set("X-VEYON-CSRF", "1");

it("requires authentication for catalogue management", async () => {
  const app = createApp(async () => false);
  await csrf(request(app).post(admin + "/categories")).send({}).expect(401);
  await request(app).get(admin + "/subcategories").expect(401);
});

describe.skipIf(!url)("Catalogue API against PostgreSQL", () => {
  let db: PrismaClient;
  let app: ReturnType<typeof createApp>;
  beforeAll(() => {
    const target = new URL(url!);
    if (!["localhost", "127.0.0.1", "[::1]"].includes(target.hostname) || target.pathname !== "/veyon_auth_test") {
      throw new Error("Use the disposable, local veyon_auth_test database");
    }
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url! }) });
    app = createApp(async () => true, { database: db });
  });
  afterAll(async () => { await db?.$disconnect(); });

  async function signIn(role: "CUSTOMER" | "ADMIN" | "SUPER_ADMIN") {
    const email = randomUUID() + "@example.test";
    const password = randomUUID();
    await db.user.create({ data: { fullName: "Catalogue Test", email, passwordHash: await hashPassword(password), role, emailVerifiedAt: new Date() } });
    const agent = request.agent(app);
    await csrf(agent.post("/api/v1/auth/login")).send({ email, password }).expect(200);
    return agent;
  }
  const fields = (slug: string, name = "Catalogue Fixture") => ({ slug, name, active: true, displayOrder: 2 });

  it("blocks customers and regular administrators and rejects cross-origin writes", async () => {
    for (const role of ["CUSTOMER", "ADMIN"] as const) {
      const agent = await signIn(role);
      await agent.get(admin + "/categories").expect(403);
      await csrf(agent.post(admin + "/subcategories")).send({}).expect(403);
    }
    const agent = await signIn("SUPER_ADMIN");
    await agent.post(admin + "/categories").send({}).expect(403);
  });

  it("manages a hierarchy with scoped uniqueness, dependent deletion, and public status filtering", async () => {
    const agent = await signIn("SUPER_ADMIN");
    const slug = "test-" + randomUUID();
    const body = { ...fields(slug), featured: false };
    const root = (await csrf(agent.post(admin + "/categories")).send(body).expect(201)).body.data;
    await csrf(agent.post(admin + "/categories")).send(body).expect(409);
    const sibling = (await csrf(agent.post(admin + "/categories")).send({ ...body, slug: slug + "-other" }).expect(201)).body.data;
    const child = { ...fields("controller"), categoryId: root.id };
    const first = (await csrf(agent.post(admin + "/subcategories")).send(child).expect(201)).body.data;
    const second = (await csrf(agent.post(admin + "/subcategories")).send({ ...child, slug: "remote-io" }).expect(201)).body.data;
    await csrf(agent.post(admin + "/subcategories")).send(child).expect(409);
    await csrf(agent.post(admin + "/subcategories")).send({ ...child, categoryId: sibling.id }).expect(201);
    await csrf(agent.patch(admin + "/categories/" + root.id)).send({ name: "Edited " + slug }).expect(200);
    await csrf(agent.patch(admin + "/subcategories/" + first.id)).send({ name: "Edited Controller" }).expect(200);
    const parents = await agent.get(admin + "/categories").query({ search: slug, limit: 1, sort: "newest" }).expect(200);
    expect(parents.body.data).toMatchObject({ total: 2, limit: 1 });
    const children = await agent.get(admin + "/subcategories").query({ categoryId: root.id, limit: 1 }).expect(200);
    expect(children.body.data.total).toBe(2);
    const detail = await request(app).get(publicPath + "/" + slug).expect(200);
    expect(detail.body.data.name).toBe("Edited " + slug);
    expect(detail.body.data.subcategories).toHaveLength(2);
    expect(detail.body.data.subcategories[0].productCount).toBe(0);
    await csrf(agent.delete(admin + "/categories/" + root.id)).expect(409);
    await csrf(agent.patch(admin + "/subcategories/" + first.id + "/status")).send({ active: false }).expect(200);
    const active = await request(app).get(publicPath + "/" + slug + "/subcategories").expect(200);
    expect(active.body.data.items.map((item: { id: string }) => item.id)).toEqual([second.id]);
    await csrf(agent.patch(admin + "/categories/" + root.id + "/status")).send({ active: false }).expect(200);
    await request(app).get(publicPath + "/" + slug).expect(404);
    await request(app).get(publicPath + "/" + slug + "/subcategories").expect(404);
    const catalogue = await request(app).get(publicPath).query({ search: slug }).expect(200);
    expect(catalogue.body.data.items.map((item: { id: string }) => item.id)).toEqual([sibling.id]);
    await csrf(agent.delete(admin + "/subcategories/" + first.id)).expect(200);
    await csrf(agent.delete(admin + "/subcategories/" + second.id)).expect(200);
    await csrf(agent.delete(admin + "/categories/" + root.id)).expect(200);
    await agent.get(admin + "/categories/" + root.id).expect(404);
  });
});
