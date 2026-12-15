import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { PrismaClient } from "../src/generated/prisma/client";
import { authConfig } from "../src/modules/auth/config";
import { hashPassword } from "../src/modules/auth/crypto";
import { amount, calculateTax, shippingOptions, taxTreatment } from "../src/modules/checkout/pricing";
import { defaults, type Settings } from "../src/modules/checkout/validation";

const delivery = { line1: "Test delivery building", line2: "Industrial road", locality: "Test area", city: "Chennai",
  stateCode: "33", pinCode: "600001", countryCode: "IN" as const };
const zone = randomUUID();
const method = randomUUID();
const config: Settings = {
  ...defaults,
  seller: { legalName: "Disposable Test Seller", tradeName: "", gstRegistered: true, gstin: "33ABCDE1234F1Z7", email: "seller@example.test",
    mobile: "+919876543210", registeredAddress: delivery, dispatchAddress: delivery },
  general: { ...defaults.general, shippingTaxRate: "18" },
  zones: [{ id: zone, name: "Tamil Nadu", description: "", states: ["33"], pins: [], ranges: [], priority: 1, active: true }],
  methods: [{ id: method, zoneId: zone, name: "Standard", description: "", pickup: false, charge: "150", freeAt: "10000",
    minimum: "0", maximum: null, dispatch: "2 days", delivery: "4 days", priority: 0, active: true }],
};
const csrf = (r: request.Test) => r.set("Origin", authConfig.origin).set("X-VEYON-CSRF", "1");
const sessions = "/api/v1/checkout/sessions";

it("splits inclusive and exclusive GST and reconciles paise", () => {
  const inclusive = calculateTax(amount("11800"), amount("18"), true, ["CGST", "SGST"]);
  expect(inclusive.taxable.toFixed(2)).toBe("10000.00");
  expect(inclusive.total.toFixed(2)).toBe("11800.00");
  expect(inclusive.taxes.map(row => row.value.toFixed(2))).toEqual(["900.00", "900.00"]);
  expect(calculateTax(amount("10000"), amount("18"), false, ["IGST"]).total.toFixed(2)).toBe("11800.00");
  const rounded = calculateTax(amount("0.11"), amount("5"), false, ["CGST", "UTGST"]);
  expect(rounded.taxes[0].value.plus(rounded.taxes[1].value).eq(rounded.gst)).toBe(true);
  expect(taxTreatment(config, "29", "29").kinds).toEqual(["IGST"]);
  expect(taxTreatment(config, "29", "33").problem).toMatch(/manual tax review/);
  expect(taxTreatment(defaults, "33", "33").problem).toMatch(/Seller/);
});

it("uses taxable thresholds, exact PIN precedence and configured serviceability", () => {
  expect(shippingOptions(config, { stateCode: "33", pinCode: "600001" }, amount("9999.99"))[0].charge).toBe("150.00");
  expect(shippingOptions(config, { stateCode: "33", pinCode: "600001" }, amount("10000"))[0].charge).toBe("0.00");
  expect(shippingOptions(config, { stateCode: "29", pinCode: "560001" }, amount("10000"))).toEqual([]);
  const exact = randomUUID();
  expect(shippingOptions({ ...config, zones: [...config.zones, { ...config.zones[0], id: exact, states: [], pins: ["600001"], priority: 40 }] },
    delivery, amount("500"))).toEqual([]);
});

it("protects checkout and administrative routes at the session boundary", async () => {
  const app = createApp(async () => false);
  await request(app).get(sessions + "/" + randomUUID()).expect(401).expect("Cache-Control", "private, no-store");
  await csrf(request(app).post(sessions)).send({ source: "BUY_NOW" }).expect(401);
  await request(app).get("/api/v1/admin/commerce-settings").expect(401);
});

const testUrl = process.env.AUTH_TEST_DATABASE_URL;
describe.skipIf(!testUrl)("Order review against disposable PostgreSQL", () => {
  let db: PrismaClient;
  let app: ReturnType<typeof createApp>;
  beforeAll(() => {
    const url = new URL(testUrl!);
    if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.pathname !== "/veyon_auth_test") {
      throw new Error("Use the disposable local veyon_auth_test database.");
    }
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: testUrl! }) });
    app = createApp(async () => true, { database: db });
  });
  afterAll(async () => { await db?.$disconnect(); });
  async function account(role: "CUSTOMER" | "SUPER_ADMIN" = "CUSTOMER") {
    const email = randomUUID() + "@example.test", password = randomUUID();
    const user = await db.user.create({ data: { email, role, fullName: "Checkout Test", emailVerifiedAt: new Date(), passwordHash: await hashPassword(password) } });
    const agent = request.agent(app);
    await csrf(agent.post("/api/v1/auth/login")).send({ email, password }).expect(200);
    return { user, agent };
  }

  it("revalidates ownership, prices, shipping and expiry without touching the cart or inventory", async () => {
    const customer = await account(), other = await account(), staff = await account("SUPER_ADMIN");
    const key = randomUUID();
    const brand = await db.brand.create({ data: { name: key, slug: key, nameKey: key } });
    const category = await db.category.create({ data: { name: key, slug: key } });
    const subcategory = await db.subcategory.create({ data: { name: key, slug: key, categoryId: category.id } });
    const product = await db.product.create({ data: {
      sku: key, slug: key, mpn: key, mpnKey: key, name: "Checkout priced product", status: "PUBLISHED", publishedAt: new Date(),
      brandId: brand.id, subcategoryId: subcategory.id, mrp: "1200.00", sellingPrice: "1180.00", gstRate: "18", quantity: 10,
      createdById: staff.user.id, updatedById: staff.user.id,
    } });
    const settingsPath = "/api/v1/admin/commerce-settings";
    await customer.agent.get(settingsPath).expect(403);
    const settings = (await staff.agent.get(settingsPath).expect(200)).body.data;
    await csrf(staff.agent.patch(settingsPath)).send({ version: settings.version, value: config }).expect(200);
    const availability="/api/v1/shipping/check-serviceability";
    const location={pinCode:delivery.pinCode,stateCode:delivery.stateCode};
    const configured=(await request(app).get(availability).query(location).expect(200)).body.data;
    expect(configured.serviceable).toBe(true);
    expect(configured.methods.length).toBeGreaterThan(0);
    await request(app).get(availability).query({...location,pinCode:"000001"}).expect(400);
    const addr = async (agent: typeof customer.agent) => (await csrf(agent.post("/api/v1/account/addresses")).send({
      ...delivery, fullName: "Checkout Test", mobile: "9876543210", type: "FACTORY",
    }).expect(201)).body.data;
    const address = await addr(customer.agent), foreign = await addr(other.agent);
    await csrf(customer.agent.post("/api/v1/cart/items")).send({ productId: product.id, quantity: 2 }).expect(200);
    const creation = { source: "BUY_NOW", token: randomUUID(), productId: product.id, quantity: 1 };
    await csrf(customer.agent.post(sessions)).send({ ...creation, price: "0" }).expect(400);
    await csrf(customer.agent.post(sessions)).send({ ...creation, quantity: 11 }).expect(409);
    const cart = (await csrf(customer.agent.post(sessions)).send({ source: "CART", token: randomUUID(), productIds: [product.id] }).expect(201)).body.data;
    expect(cart.products[0].quantity).toBe(2);
    let quote = (await csrf(customer.agent.post(sessions)).send(creation).expect(201)).body.data;
    expect((await csrf(customer.agent.post(sessions)).send(creation).expect(201)).body.data.id).toBe(quote.id);
    const url = sessions + "/" + quote.id;
    await other.agent.get(url).expect(404);
    const patch = (section: string, value: object) => csrf(customer.agent.patch(url + "/" + section)).send({ version: quote.version, value });
    await patch("address", { deliveryId: foreign.id }).expect(404);
    quote = (await patch("address", { deliveryId: address.id }).expect(200)).body.data;
    const billing = { type: "INDIVIDUAL", sameAsDelivery: true, contact: {
      fullName: "Checkout Test", billingEmail: customer.user.email, mobile: "+919876543210",
    } } as const;
    quote = (await patch("billing", billing).expect(200)).body.data;
    quote = (await patch("shipping", { shippingId: method }).expect(200)).body.data;
    expect(quote.problems).toEqual([]);
    expect(quote.summary).toMatchObject({ taxable: "1000.00", productTax: "180.00", shipping: "150.00", shippingTax: "27.00", payable: "1357.00" });
    const old = quote.revision;
    await db.product.update({ where: { id: product.id }, data: { sellingPrice: "1190.00" } });
    const review = (revision: string, acceptChanges: boolean) => csrf(customer.agent.post(url + "/review")).send({ version: quote.version, value: { revision, acceptChanges } });
    await review(old, true).expect(409);
    quote = (await customer.agent.get(url).expect(200)).body.data;
    expect(quote.priceChanged).toBe(true);
    await review(quote.revision, false).expect(409);
    quote = (await review(quote.revision, true).expect(200)).body.data;
    expect(quote.status).toBe("READY_FOR_ORDER");
    expect(await db.product.findUnique({ where: { id: product.id } })).toMatchObject({ quantity: 10 });
    expect((await customer.agent.get("/api/v1/cart").expect(200)).body.data.cartCount).toBe(2);
    const business = (await csrf(customer.agent.post("/api/v1/account/billing-profiles")).send({
      profileName: "Factory accounts", companyName: "Test customer company", gstRegistration: "UNREGISTERED",
      billingEmail: customer.user.email, contactName: "Checkout Test", mobile: "9876543210",
      address: { mode: "saved", id: address.id },
    }).expect(201)).body.data;
    quote = (await patch("billing", { type: "BUSINESS", profileId: business.id }).expect(200)).body.data;
    expect(quote.billing.type).toBe("BUSINESS");
    expect(quote.problems).toEqual([]);
    const extra = { purchaseOrder: "PO-TEST", project: "", department: "", remarks: "", deliveryInstructions: "" };
    const concurrent = await Promise.all([patch("additional-information", extra), patch("additional-information", { ...extra, project: "Test" })]);
    expect(concurrent.map(response => response.status).sort()).toEqual([200, 409]);
    quote = concurrent.find(response => response.status === 200)!.body.data;
    await db.checkoutSession.update({ where: { id: quote.id }, data: { expiresAt: new Date(0) } });
    expect((await customer.agent.get(url).expect(200)).body.data.status).toBe("EXPIRED");
    await patch("items", { quantity: 2 }).expect(410);
  });
});
