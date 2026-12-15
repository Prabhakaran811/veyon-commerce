import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { PrismaClient } from "../src/generated/prisma/client";
import { authConfig } from "../src/modules/auth/config";
import { hashPassword } from "../src/modules/auth/crypto";
import { addressInput, gstinError, registrationError, states } from "../src/modules/customer-account/validation";

const addresses = "/api/v1/account/addresses";
const profiles = "/api/v1/account/billing-profiles";
const csrf = (test: request.Test) => test.set("Origin", authConfig.origin).set("X-VEYON-CSRF", "1");
const fixture = {
  fullName: "Customer Test", mobile: "+91 98765-43210", label: "Test factory", type: "FACTORY",
  line1: "Plot 7", line2: "Test Street", locality: "Industrial Estate", city: "Bengaluru", stateCode: "29", pinCode: "560001",
};
const manual = { countryCode: "IN", line1: "Plot 38", city: "Bengaluru", stateCode: "29", pinCode: "560001" };
const gstin = "29ABCDE1234F1ZW";
const company = {
  profileName: "Engineering office", companyName: "Example Engineering", gstRegistration: "REGISTERED",
  gstin: gstin.toLowerCase(), billingEmail: "Accounting@EXAMPLE.test", contactName: "Test Contact", mobile: "09876543210",
};

describe("India customer validation", () => {
  it("validates all 36 domestic state options, PIN codes and Indian mobile numbers", () => {
    expect(states).toHaveLength(36);
    expect(new Set(states.map(state => state.code)).size).toBe(36);
    expect(addressInput.parse(fixture)).toMatchObject({ mobile: "+919876543210", countryCode: "IN", stateCode: "29" });
    for (const invalid of [{ pinCode: "56001" }, { mobile: "1234567890" }, { stateCode: "00" }, { city: "<script>" }, { countryCode: "US" }, { customerId: randomUUID() }]) {
      expect(addressInput.safeParse({ ...fixture, ...invalid }).success).toBe(false);
    }
  });

  it("validates GSTIN format, state and checksum independently of government registration", () => {
    expect(gstinError(gstin.toLowerCase(), "29")).toBeUndefined();
    expect(gstinError(gstin.slice(0, -1) + "0", "29")).toMatch(/checksum/);
    expect(gstinError("99" + gstin.slice(2))).toMatch(/state code/);
    expect(gstinError(gstin, "33")).toMatch(/match/);
    expect(gstinError("29SHORT")).toMatch(/15-character/);
    expect(registrationError("REGISTERED", null)).toMatch(/required/);
    expect(registrationError("UNREGISTERED", null)).toBeUndefined();
  });

  it("keeps customer endpoints private and returns the public state list", async () => {
    const app = createApp(async () => false);
    await request(app).get(addresses).expect(401).expect("Cache-Control", "private, no-store");
    await request(app).get(profiles).expect(401);
    await csrf(request(app).post(profiles + "/validate-gstin")).send({ gstin }).expect(401);
    const result = await request(app).get("/api/v1/locations/india/states").expect(200);
    expect(result.body.data).toContainEqual({ code: "38", name: "Ladakh" });
  });
});

const testUrl = process.env.AUTH_TEST_DATABASE_URL;
describe.skipIf(!testUrl)("Address and billing isolation in PostgreSQL", () => {
  let db: PrismaClient;
  let app: ReturnType<typeof createApp>;
  beforeAll(() => {
    const url = new URL(testUrl!);
    if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.pathname !== "/veyon_auth_test") {
      throw new Error("Use only the disposable local veyon_auth_test database");
    }
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: testUrl! }) });
    app = createApp(async () => true, { database: db });
  });
  afterAll(async () => { await db?.$disconnect(); });

  async function customer(role: "CUSTOMER" | "SUPER_ADMIN" = "CUSTOMER") {
    const password = randomUUID();
    const email = randomUUID() + "@example.test";
    const user = await db.user.create({ data: {
      email, role, fullName: "Account Test", emailVerifiedAt: new Date(), passwordHash: await hashPassword(password),
    } });
    const agent = request.agent(app);
    const login = () => csrf(agent.post("/api/v1/auth/login")).send({ email, password }).expect(200);
    await login();
    return { user, agent, login };
  }

  it("serializes default updates and preserves multiple addresses across sign-out", async () => {
    const { user, agent, login } = await customer();
    await agent.post(addresses).send(fixture).expect(403);
    const first = (await csrf(agent.post(addresses)).send({ ...fixture, defaultBilling: true }).expect(201)).body.data;
    expect(first).toMatchObject({ defaultDelivery: true, defaultBilling: true });
    const second = (await csrf(agent.post(addresses)).send({ ...fixture, label: "Warehouse", type: "WAREHOUSE" }).expect(201)).body.data;
    await Promise.all([first, second].map(row => csrf(agent.patch(addresses + "/" + row.id + "/default-delivery")).expect(200)));
    await csrf(agent.patch(addresses + "/" + second.id + "/default-billing")).expect(200);
    const edited = (await csrf(agent.patch(addresses + "/" + second.id)).send({ city: "Mysuru", alternateMobile: "  " }).expect(200)).body.data;
    expect(edited).toMatchObject({ city: "Mysuru", alternateMobile: null, defaultBilling: true });
    expect(await db.customerAddress.count({ where: { customerId: user.id, defaultDelivery: true } })).toBe(1);
    expect(await db.customerAddress.count({ where: { customerId: user.id, defaultBilling: true } })).toBe(1);
    await csrf(agent.post("/api/v1/auth/logout")).expect(200);
    await agent.get(addresses).expect(401);
    await login();
    expect((await agent.get(addresses).expect(200)).body.data).toHaveLength(2);
    const removed = await csrf(agent.delete(addresses + "/" + second.id)).expect(200);
    expect(removed.body.data.reassigned).toBe(true);
    expect((await agent.get(addresses + "/" + first.id).expect(200)).body.data).toMatchObject({ defaultBilling: true, defaultDelivery: true });
  });

  it("keeps billing snapshots stable, protects ownership and enforces scoped references", async () => {
    const first = await customer(), other = await customer();
    const a = (await csrf(first.agent.post(addresses)).send(fixture).expect(201)).body.data;
    const b = (await csrf(other.agent.post(addresses)).send(fixture).expect(201)).body.data;
    const saved = { mode: "saved", id: a.id };
    await other.agent.get(addresses + "/" + a.id).expect(404);
    await csrf(other.agent.delete(addresses + "/" + a.id)).expect(404);
    await csrf(other.agent.post(profiles)).send({ ...company, address: saved }).expect(404);
    await csrf(first.agent.post(profiles)).send({ ...company, gstin: "", address: saved }).expect(400);
    await csrf(first.agent.post(profiles)).send({ ...company, address: { mode: "manual", details: { ...manual, stateCode: "33" } } }).expect(400);
    const validation = await csrf(first.agent.post(profiles + "/validate-gstin")).send({ gstin, stateCode: "29" }).expect(200);
    expect(validation.body.data).toMatchObject({ formatValid: true, governmentVerified: false, verification: "FORMAT_ONLY" });
    const one = (await csrf(first.agent.post(profiles)).send({ ...company, address: saved, isDefault: true }).expect(201)).body.data;
    const two = (await csrf(first.agent.post(profiles)).send({ ...company, gstRegistration: "UNREGISTERED", gstin: null,
      address: { mode: "manual", details: manual } }).expect(201)).body.data;
    await other.agent.get(profiles + "/" + one.id).expect(404);
    await csrf(other.agent.patch(profiles + "/" + one.id)).send({ companyName: "Denied" }).expect(404);
    await csrf(other.agent.delete(profiles + "/" + one.id)).expect(404);
    await other.agent.get(profiles).set("X-VEYON-Account", first.user.id).expect(409);
    await expect(db.businessBillingProfile.update({ where: { id: one.id }, data: { savedAddressId: b.id } })).rejects.toMatchObject({ code: "P2003" });
    await expect(db.businessBillingProfile.update({ where: { id: two.id }, data: { isDefault: true } })).rejects.toMatchObject({ code: "P2002" });
    await csrf(first.agent.patch(addresses + "/" + a.id)).send({ city: "Coimbatore", stateCode: "33" }).expect(200);
    const edited = await csrf(first.agent.patch(profiles + "/" + one.id)).send({ tradeName: "Renamed business" }).expect(200);
    expect(edited.body.data).toMatchObject({ gstin, billingStateCode: "29", registeredAddress: { city: "Bengaluru" } });
    const deleted = await csrf(first.agent.delete(addresses + "/" + a.id)).expect(200);
    expect(deleted.body.data.detachedProfiles).toBe(1);
    expect((await first.agent.get(profiles + "/" + one.id).expect(200)).body.data).toMatchObject({
      savedAddressId: null, gstStateCode: "29", registeredAddress: { city: "Bengaluru" },
    });
    await Promise.all([one, two].map(row => csrf(first.agent.patch(profiles + "/" + row.id + "/default")).expect(200)));
    expect(await db.businessBillingProfile.count({ where: { customerId: first.user.id, isDefault: true } })).toBe(1);
    await csrf(first.agent.delete(profiles + "/" + two.id)).expect(200);
    await first.agent.get(profiles + "/" + two.id).expect(404);
    const staff = await customer("SUPER_ADMIN");
    await staff.agent.get(addresses).expect(403);
    await staff.agent.get(profiles).expect(403);
  });
});
