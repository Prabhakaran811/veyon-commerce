import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { Prisma, PrismaClient } from "../src/generated/prisma/client";
import { authConfig } from "../src/modules/auth/config";
import { hashPassword } from "../src/modules/auth/crypto";
import type { CardProduct } from "../src/modules/products/service";
import { applyAction, maximum, mergeEntries, purchaseProblem, purchaseState } from "../src/modules/shopping/service";
import type { Entry } from "../src/modules/shopping/schemas";

const now = new Date("2026-12-12T08:00:00Z");
const id = randomUUID();
const decimal = (value: string) => new Prisma.Decimal(value);
const reference = { id: randomUUID(), name: "Fixture", slug: "fixture", active: true };
const sample: CardProduct = {
  id, name: "Industrial controller", active: true, status: "PUBLISHED", availability: "IN_STOCK",
  brand: reference, subcategory: { ...reference, category: reference }, images: [], specifications: [],
  mrp: decimal("120"), sellingPrice: decimal("100"), offerPrice: decimal("90"), gstRate: decimal("18"),
  priceIncludesGst: false, rfqOnly: false, offerEnabled: true, offerStart: now,
  offerEnd: new Date(now.getTime() + 1_000), trackStock: true, allowBackorder: false,
  quantity: 12, lowStock: 3, minOrder: 3, maxOrder: 11, increment: 2,
  reserved: 0, allocated: 0, backordered: 0,
  slug: "controller", sku: "CONTROLLER", mpn: null, mpnKey: null, model: null, series: null, country: null,
  condition: "NEW", shortDescription: null, description: null, brandId: reference.id, subcategoryId: reference.id,
  hsn: null, dispatch: null, unit: "PIECE", weight: null, packageWeight: null, weightUnit: null,
  length: null, width: null, height: null, dimensionUnit: null, warrantyDuration: null, warrantyType: null,
  warrantyDescription: null, packageContents: null, returnEligible: false, returnPolicy: null, featured: false,
  newArrival: false, bestSeller: false, metaTitle: null, metaDescription: null, keywords: null, displayOrder: 0,
  publishedAt: now, createdAt: now, updatedAt: now, createdById: id, updatedById: id,
};
const products = (overrides?: Partial<CardProduct>) => new Map([[id, { ...sample, ...overrides }]]);
const row = (quantity: number, list: Entry["list"] = "CART", productId: string = id): Entry => ({
  productId, list, quantity, selected: list === "CART", addedAt: now.toISOString(), lastPrice: "106.20",
});
const csrf = (r: request.Test) => r.set("Origin", authConfig.origin).set("X-VEYON-CSRF", "1");

describe("Shopping rules", () => {
  it("validates minimum, increment, maximum, stock and backorders", () => {
    expect(maximum(sample)).toBe(11);
    expect(maximum({ ...sample, quantity: 8 })).toBe(7);
    expect(purchaseProblem(sample, now, 2)).toMatch(/Minimum/);
    expect(purchaseProblem(sample, now, 4)).toMatch(/steps of 2/);
    expect(purchaseProblem(sample, now, 12)).toMatch(/Maximum/);
    expect(purchaseProblem({ ...sample, quantity: 1 }, now, 3)).toMatch(/out of stock/);
    expect(purchaseProblem({ ...sample, quantity: 1, allowBackorder: true }, now, 3)).toBeNull();
  });

  it("calculates selected lines using Decimal prices and GST exactly once", () => {
    const entries = [row(3), row(5, "SAVED"), row(1, "WISHLIST")];
    expect(purchaseState(entries, products(), now).summary).toMatchObject({
      totalMrp: "424.80", regularSubtotal: "354.00", productDiscount: "70.80", offerSavings: "35.40",
      subtotal: "270.00", gst: "48.60", total: "318.60", savings: "106.20", distinctProducts: 1, itemQuantity: 3,
    });
    const inclusive = purchaseState([row(3)], products({ priceIncludesGst: true }), now);
    expect(inclusive.summary).toMatchObject({ total: "270.00", gst: "41.19" });
    const later = purchaseState([row(3)], products(), sample.offerEnd!);
    expect(later.summary.total).toBe("354.00");
    expect(later.items[0].priceChanged).toBe(true);
    const deselected = purchaseState([{ ...row(3), selected: false }], products(), now);
    expect(deselected.summary.total).toBe("0.00");
  });

  it("adjusts merged quantities, deduplicates wishlists and preserves a failed purchase in saved items", () => {
    const result = mergeEntries([row(7), row(1, "WISHLIST")], [row(7), row(1, "WISHLIST")], products(), now);
    expect(result.state.map(item => item.quantity)).toEqual([11, 1]);
    expect(result.notices).toHaveLength(1);
    expect(mergeEntries([], [row(3)], products({ rfqOnly: true }), now).state[0].list).toBe("SAVED");
  });

  it("retains archived or missing rows and never moves RFQ products into the cart", () => {
    const wish = [row(1, "WISHLIST")];
    expect(purchaseState([row(3)], products({ status: "ARCHIVED" }), now).items[0]).toMatchObject({ product: null, subtotal: null });
    expect(purchaseState([row(3)], new Map(), now).items).toHaveLength(1);
    expect(purchaseProblem({ ...sample, brand: { ...reference, active: false } }, now)).toMatch(/no longer listed/);
    expect(() => applyAction(wish, { type: "transfer", from: "WISHLIST", to: "CART", productIds: [id], keep: false }, products({ rfqOnly: true }), now)).toThrow(/quote/);
    expect(wish).toHaveLength(1);
  });
});

it("requires authentication for account lists and rejects duplicate guest inputs", async () => {
  const app = createApp(async () => false);
  await request(app).get("/api/v1/cart").expect(401);
  await request(app).get("/api/v1/wishlist").expect(401);
  await csrf(request(app).post("/api/v1/cart/merge")).send({ token: randomUUID(), entries: [] }).expect(401);
  await request(app).post("/api/v1/cart/validate").send({ entries: [row(3), row(3)] }).expect(400);
  await request(app).post("/api/v1/cart/validate").send({ entries: [{ ...row(3), price: "0.00" }] }).expect(400);
});

const testUrl = process.env.AUTH_TEST_DATABASE_URL;
describe.skipIf(!testUrl)("Customer shopping in disposable PostgreSQL", () => {
  let db: PrismaClient;
  let app: ReturnType<typeof createApp>;
  beforeAll(() => {
    const url = new URL(testUrl!);
    if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.pathname !== "/veyon_auth_test") {
      throw new Error("Use the disposable local veyon_auth_test database");
    }
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: testUrl! }) });
    app = createApp(async () => true, {
      database: db,
      google: {
        authorize: state => "https://accounts.google.com/o/oauth2/v2/auth?state=" + state,
        exchange: async () => ({
          subject: randomUUID(), email: randomUUID() + "@example.test", name: "Google shopping customer",
          picture: "https://lh3.googleusercontent.com/example",
        }),
      },
    });
  });
  afterAll(async () => { await db?.$disconnect(); });

  async function account() {
    const password = randomUUID();
    const user = await db.user.create({ data: {
      email: randomUUID() + "@example.test", fullName: "Shopping test", emailVerifiedAt: new Date(), passwordHash: await hashPassword(password),
    } });
    const agent = request.agent(app);
    await csrf(agent.post("/api/v1/auth/login")).send({ email: user.email, password }).expect(200);
    return { user, agent };
  }

  it("isolates accounts and deduplicates concurrent merges and wishlist writes", async () => {
    const one = await account(), two = await account();
    const key = randomUUID();
    const brand = await db.brand.create({ data: { name: key, nameKey: key, slug: key } });
    const category = await db.category.create({ data: { name: key, slug: key } });
    const subcategory = await db.subcategory.create({ data: { name: key, slug: key, categoryId: category.id } });
    const product = await db.product.create({ data: {
      name: key, slug: key, sku: key, mpn: key, mpnKey: key, brandId: brand.id, subcategoryId: subcategory.id, status: "PUBLISHED",
      publishedAt: new Date(), sellingPrice: "100", mrp: "120", quantity: 20,
      createdById: one.user.id, updatedById: one.user.id,
    } });
    const body = { token: randomUUID(), entries: [row(3, "CART", product.id), row(1, "WISHLIST", product.id)] };
    const guest = await request(app).post("/api/v1/cart/validate").send({ entries: [], action: { type: "add", list: "CART", productId: product.id } }).expect(200);
    expect(guest.body.data.cartCount).toBe(1);
    await Promise.all([0, 1].map(() => csrf(one.agent.post("/api/v1/cart/merge")).send(body).expect(200)));
    const summary = await one.agent.get("/api/v1/cart").expect(200);
    expect(summary.body.data.cartCount).toBe(3);
    expect(summary.body.data.wishlistCount).toBe(1);
    await Promise.all([0, 1].map(() => csrf(one.agent.post("/api/v1/cart/items")).send({ productId: product.id }).expect(200)));
    await Promise.all([0, 1].map(() => csrf(one.agent.post("/api/v1/wishlist/items")).send({ productId: product.id }).expect(200)));
    expect(await db.shoppingItem.count({ where: { customerId: one.user.id, list: "WISHLIST" } })).toBe(1);
    expect(await db.shoppingItem.findFirst({ where: { customerId: one.user.id, list: "CART" } })).toMatchObject({ quantity: 5 });
    await csrf(two.agent.patch("/api/v1/cart/items/" + product.id)).send({ quantity: 8 }).expect(404);
    await csrf(two.agent.post("/api/v1/cart/merge")).send({ ...body, expectedAccount: one.user.id }).expect(409);
    expect((await two.agent.get("/api/v1/cart").expect(200)).body.data.cartCount).toBe(0);
    await csrf(one.agent.post("/api/v1/cart/items/" + product.id + "/save-for-later")).expect(200);
    expect((await one.agent.get("/api/v1/cart").expect(200)).body.data.cartCount).toBe(0);
    await csrf(one.agent.post("/api/v1/cart/items/" + product.id + "/move-to-cart")).expect(200);
    expect((await one.agent.get("/api/v1/cart").expect(200)).body.data.cartCount).toBe(5);
    expect(await db.cartAddition.findUnique({ where: { productId: product.id } })).toMatchObject({ count: 4 });

    const google = request.agent(app);
    const authorize = await google.get("/api/v1/auth/google").query({ next: "/cart" }).expect(303);
    const state = new URL(authorize.headers.location).searchParams.get("state");
    await google.get("/api/v1/auth/google/callback").query({ state, code: "shopping-test" })
      .expect(303).expect("Location", authConfig.origin + "/cart");
    expect((await google.get("/api/v1/cart").expect(200)).body.data.cartCount).toBe(0);
    await csrf(google.post("/api/v1/cart/merge")).send(body).expect(200);
    await csrf(google.post("/api/v1/cart/merge")).send(body).expect(200);
    expect((await google.get("/api/v1/cart").expect(200)).body.data).toMatchObject({ cartCount: 3, wishlistCount: 1 });
  });
});
