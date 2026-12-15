import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { Prisma, PrismaClient } from "../src/generated/prisma/client";
import { authConfig } from "../src/modules/auth/config";
import { hashPassword } from "../src/modules/auth/crypto";
import { priceProduct, stockStatus } from "../src/modules/products/pricing";
import { validatePdf } from "../src/modules/products/media";

vi.hoisted(() => {
  vi.stubEnv("SUPABASE_URL", "https://product-storage.example.test");
  vi.stubEnv("SUPABASE_STORAGE_KEY", "sb_secret_fixture");
});

const testUrl = process.env.AUTH_TEST_DATABASE_URL;
const admin = "/api/v1/admin/products";
const publicPath = "/api/v1/products";
const csrf = (test: request.Test) => test.set("Origin", authConfig.origin).set("X-VEYON-CSRF", "1");
const decimal = (number: string) => new Prisma.Decimal(number);
const zero = new Date("2026-12-11T10:00:00Z");
const fields = {
  mrp: decimal("25000"), sellingPrice: decimal("22000"), offerPrice: decimal("19999"),
  offerEnabled: true, offerStart: zero, offerEnd: new Date("2026-12-11T12:00:00Z"),
  gstRate: decimal("18"), priceIncludesGst: true, rfqOnly: false,
};
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+XtrEAAAAASUVORK5CYII=", "base64");
const pdf = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n");

it("calculates inclusive and exclusive Decimal pricing and exact offer boundaries", () => {
  expect(priceProduct(fields, zero)).toMatchObject({ final: "19999.00", mrp: "25000.00", savings: "5001.00", discount: 20, onOffer: true });
  expect(priceProduct(fields, new Date(zero.valueOf() - 1))).toMatchObject({ final: "22000.00", onOffer: false });
  expect(priceProduct(fields, fields.offerEnd)).toMatchObject({ final: "22000.00", onOffer: false });
  expect(priceProduct({ ...fields, priceIncludesGst: false }, zero)).toMatchObject({
    final: "23598.82", mrp: "29500.00", gst: "3599.82", savings: "5901.18", discount: 20,
  });
  expect(priceProduct({ ...fields, rfqOnly: true }, zero)).toBeNull();
});

it("uses minimum order quantities to derive availability and rejects mislabeled PDF bytes", () => {
  const item = { quantity: 2, minOrder: 5, lowStock: 8, trackStock: true, allowBackorder: false, availability: "ON_REQUEST" as const };
  expect(stockStatus(item)).toBe("OUT_OF_STOCK");
  expect(stockStatus({ ...item, allowBackorder: true })).toBe("BACKORDER");
  expect(stockStatus({ ...item, quantity: 6 })).toBe("LIMITED_STOCK");
  expect(stockStatus({ ...item, quantity: 9 })).toBe("IN_STOCK");
  expect(() => validatePdf(Buffer.from("<html>"), "application/pdf")).toThrow();
  expect(validatePdf(pdf, "application/pdf").length).toBe(pdf.length);
});

it("denies unauthenticated catalogue writes and media uploads", async () => {
  const app = createApp(async () => false);
  await csrf(request(app).post(admin)).send({ name: "Denied" }).expect(401);
  await csrf(request(app).post(admin + "/" + randomUUID() + "/images")).set("Content-Type", "image/png").send(png).expect(401);
});

describe.skipIf(!testUrl)("Product module with PostgreSQL", () => {
  let db: PrismaClient;
  let app: ReturnType<typeof createApp>;
  beforeAll(() => {
    const url = new URL(testUrl!);
    if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.pathname !== "/veyon_auth_test") {
      throw new Error("Point product tests at disposable local veyon_auth_test");
    }
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: testUrl! }) });
    app = createApp(async () => true, { database: db });
  });
  afterAll(async () => { await db?.$disconnect(); });

  async function account(role: "CUSTOMER" | "SUPER_ADMIN") {
    const email = randomUUID() + "@example.test";
    const password = randomUUID();
    await db.user.create({ data: { email, passwordHash: await hashPassword(password), fullName: "Product Test", role, emailVerifiedAt: new Date() } });
    const agent = request.agent(app);
    await csrf(agent.post("/api/v1/auth/login")).send({ email, password }).expect(200);
    return agent;
  }
  async function fixture() {
    const key = randomUUID();
    const category = await db.category.create({ data: { name: "Automation " + key, slug: "automation-" + key } });
    const subcategory = await db.subcategory.create({ data: { name: "Controllers", slug: "controllers", categoryId: category.id } });
    const brand = await db.brand.create({ data: { name: "Brand " + key, nameKey: key, slug: "brand-" + key } });
    return { category, subcategory, brand, key };
  }

  it("publishes validated products, filters by their hierarchy and specs, and returns real public counts", async () => {
    const agent = await account("SUPER_ADMIN");
    const guest = await account("CUSTOMER");
    await guest.get(admin).expect(403);
    const { category, subcategory, brand, key } = await fixture();
    const route = "/api/v1/admin/specification-templates";
    await csrf(agent.post(route)).send({ name: "Electrical", subcategoryId: subcategory.id, fields: [
      { group: "Power", name: "Voltage", type: "NUMBER", unit: "V", filterable: true },
      { group: "Power", name: "Phase", type: "OPTION", options: ["Single", "Three"], filterable: true },
    ] }).expect(201);
    const name = "Controller " + key;
    const draft = (await csrf(agent.post(admin)).send({ name }).expect(201)).body.data;
    await request(app).get(publicPath + "/" + draft.slug).expect(404);
    await csrf(agent.patch(admin + "/" + draft.id + "/status")).send({ status: "PUBLISHED" }).expect(400);
    const dto = {
      brandId: brand.id, categoryId: category.id, subcategoryId: subcategory.id, mpn: "MPN-" + key,
      mrp: "25000", sellingPrice: "22000", offerEnabled: true, offerPrice: "19999",
      offerStart: new Date(Date.now() - 60000).toISOString(), offerEnd: new Date(Date.now() + 60000).toISOString(),
      quantity: 12, gstRate: "18", featured: true, newArrival: true,
      description: '<p onmouseover="bad()">Product</p><script>alert(1)</script>',
      specifications: [{ group: "Power", name: "Voltage", value: "024.0", unit: "v", type: "NUMBER", filterable: true }],
    };
    await csrf(agent.patch(admin + "/" + draft.id)).send({ ...dto, status: "PUBLISHED", categoryId: randomUUID() }).expect(400);
    await csrf(agent.patch(admin + "/" + draft.id)).send({ ...dto, status: "PUBLISHED" }).expect(200);
    await csrf(agent.post(admin)).send({ name: name + " copy", brandId: brand.id, mpn: dto.mpn.toLowerCase() }).expect(409);
    const detail = (await request(app).get(publicPath + "/" + draft.slug).expect(200)).body.data;
    expect(detail).toMatchObject({ description: "<p>Product</p>", availability: "IN_STOCK", price: { final: "19999.00", discount: 20 } });
    expect(detail.createdById).toBeUndefined();
    for (const search of [name, draft.sku, dto.mpn]) {
      const results = (await request(app).get(publicPath).query({ search }).expect(200)).body.data;
      expect(results.items[0].id).toBe(draft.id);
    }
    const filters = (await request(app).get(publicPath + "/filters").query({ brand: brand.slug }).expect(200)).body.data;
    expect(filters.specifications).toMatchObject([{ label: "024.0", value: "24", count: 1 }]);
    const list = (await request(app).get(publicPath).query({
      category: category.slug, subcategory: category.slug + "/" + subcategory.slug, brand: brand.slug, maxPrice: "20000",
      inStock: "true", specifications: JSON.stringify([{ key: filters.specifications[0].key, value: "24" }]), sort: "price-asc",
    }).expect(200)).body.data;
    expect(list.total).toBe(1);
    expect((await request(app).get("/api/v1/brands/" + brand.slug).expect(200)).body.data.productCount).toBe(1);
    expect((await request(app).get("/api/v1/categories/" + category.slug).expect(200)).body.data.subcategories[0].productCount).toBe(1);
    expect((await request(app).get(publicPath + "/offers").query({ brand: brand.slug }).expect(200)).body.data.total).toBe(1);
    expect((await request(app).get(publicPath + "/featured").query({ brand: brand.slug }).expect(200)).body.data.total).toBe(1);
    expect((await request(app).get(publicPath + "/new-arrivals").query({ brand: brand.slug }).expect(200)).body.data.total).toBe(1);
    await csrf(agent.delete("/api/v1/admin/brands/" + brand.id)).expect(409);
    await csrf(agent.delete("/api/v1/admin/subcategories/" + subcategory.id)).expect(409);
    const copy = (await csrf(agent.post(admin + "/" + draft.id + "/duplicate")).expect(201)).body.data;
    expect(copy).toMatchObject({ status: "DRAFT", mpn: null, active: false });
    expect(copy.sku).not.toBe(draft.sku);
    await csrf(agent.delete(admin + "/" + copy.id)).expect(200);
    await db.brand.update({ where: { id: brand.id }, data: { active: false } });
    await request(app).get(publicPath + "/" + draft.slug).expect(404);
    await db.brand.update({ where: { id: brand.id }, data: { active: true } });
    await db.category.update({ where: { id: category.id }, data: { active: false } });
    await request(app).get(publicPath + "/" + draft.slug).expect(404);
    await db.category.update({ where: { id: category.id }, data: { active: true } });
    await csrf(agent.patch(admin + "/" + draft.id)).send({ rfqOnly: true }).expect(200);
    const rfq = (await request(app).get(publicPath + "/" + draft.slug).expect(200)).body.data;
    expect(rfq.price).toBeNull();
    expect(rfq.mrp).toBeUndefined();
    await csrf(agent.patch(admin + "/" + draft.id + "/status")).send({ status: "ARCHIVED" }).expect(200);
    await csrf(agent.delete(admin + "/" + draft.id)).expect(409);
  });

  it("uploads and reorders images and restricts private document and image reads until published", async () => {
    const agent = await account("SUPER_ADMIN");
    const { category, subcategory, brand, key } = await fixture();
    const draft = (await csrf(agent.post(admin)).send({
      name: "File Test " + key, categoryId: category.id, subcategoryId: subcategory.id, brandId: brand.id,
      mpn: key, rfqOnly: true,
    }).expect(201)).body.data;
    const path = admin + "/" + draft.id;
    const files = new Map<string, Buffer>();
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = new URL(String(input));
      if (init?.method === "POST") {
        files.set(url.pathname, Buffer.from(init.body as Uint8Array));
        return new Response(null, { status: 200 });
      }
      if (init?.method === "GET") {
        const bytes = files.get(url.pathname.replace("/authenticated/", "/"));
        return bytes ? new Response(new Uint8Array(bytes)) : new Response(null, { status: 404 });
      }
      return new Response(null, { status: 200 });
    });
    try {
      await csrf(agent.post(path + "/images")).set("Content-Type", "image/png").send(Buffer.alloc(32)).expect(415);
      const imageA = (await csrf(agent.post(path + "/images")).set("Content-Type", "image/png").send(png).expect(201)).body.data;
      const imageB = (await csrf(agent.post(path + "/images")).set("Content-Type", "image/png").send(png).expect(201)).body.data;
      await csrf(agent.patch(path + "/images/" + imageB.id)).send({ primary: true, alt: "Second image" }).expect(200);
      await csrf(agent.patch(path + "/images/reorder")).send({ ids: [imageB.id, imageA.id] }).expect(200);
      const doc = (await csrf(agent.post(path + "/documents")).set("Content-Type", "application/pdf").send(pdf).expect(201)).body.data;
      await csrf(agent.patch(path + "/documents/" + doc.id)).send({ title: "Datasheet", type: "DATASHEET" }).expect(200);
      await request(app).get(publicPath + "/assets/" + doc.id).expect(404);
      await request(app).get(publicPath + "/assets/" + imageB.id).expect(404);
      await agent.get(path + "/assets/" + doc.id).expect(200).expect("Content-Type", "application/pdf");
      await csrf(agent.patch(path + "/status")).send({ status: "PUBLISHED" }).expect(200);
      const detail = (await request(app).get(publicPath + "/" + draft.slug).expect(200)).body.data;
      expect(detail.images.map((image: { id: string }) => image.id)).toEqual([imageB.id, imageA.id]);
      expect(detail.documents[0].title).toBe("Datasheet");
      await request(app).get(publicPath + "/assets/" + doc.id + "?download=1").expect(200).expect("Content-Disposition", /attachment/);
      await request(app).get(publicPath + "/assets/" + imageB.id).expect(200).expect("Content-Type", "image/png");
    } finally { fetch.mockRestore(); }
  });
});
