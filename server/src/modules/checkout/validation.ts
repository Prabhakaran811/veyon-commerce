import { z } from "zod";
import { billingAddressInput, gstinError, individualBillingInput, stateCode } from "../customer-account/validation";
import { maxQuantity } from "../shopping/limits";

export const uuid = z.uuid();
export const quantity = z.number().int().min(1).max(maxQuantity);
const money = z.string().regex(/^\d{1,12}(?:\.\d{1,2})?$/, "Enter a non-negative INR amount.");
const text = (size: number) => z.string().trim().max(size).refine(value => !/[<>\u0000-\u001f\u007f]/.test(value), "Enter plain text.");
const required = (size: number) => text(size).refine(Boolean, "This field is required.");
const pin = z.string().regex(/^[1-9]\d{5}$/);
const range = z.object({ from: pin, to: pin }).strict().refine(row => row.from <= row.to, "PIN range end must follow start.");
export const paymentType = z.enum(["UPI", "CARD", "NET_BANKING", "BANK_TRANSFER", "COD"]);
const bounds = { minimum: money, maximum: money.nullable() };
const ranked = { active: z.boolean(), priority: z.number().int().min(0).max(9999) };
export const zoneInput = z.object({
  id: uuid, name: required(100), description: text(240), states: z.array(stateCode).max(36),
  pins: z.array(pin).max(200), ranges: z.array(range).max(100), ...ranked,
}).strict().refine(row => row.states.length + row.pins.length + row.ranges.length > 0, "Define at least one location for the zone.");
export const methodInput = z.object({
  id: uuid, zoneId: uuid, name: required(100), description: text(240), pickup: z.boolean(),
  charge: money, freeAt: money.nullable(), ...bounds, dispatch: required(80), delivery: required(80), ...ranked,
}).strict();
export const paymentInput = z.object({
  type: paymentType, name: required(100), ...bounds, states: z.array(stateCode).max(36), ...ranked,
  shippingIds: z.array(uuid).max(100).optional(),
  acceptOrders: z.boolean().optional(),
  zoneIds: z.array(uuid).max(50).optional(),
  excludedProductIds: z.array(uuid).max(200).optional(),
  reviewAbove: money.nullable().optional(),
  fee: money.optional(),
  feeTaxRate: z.string().regex(/^\d{1,2}(?:\.\d{1,2})?$/).optional(),
  instructions: z.string().trim().max(1500).optional(),
  verifiedInstructions: z.boolean().optional(),
}).strict();
export const generalInput = z.object({
  minimum: money, maximum: money.nullable(), expiresMinutes: z.number().int().min(5).max(180),
  dispatch: text(80), backorders: z.boolean(), individual: z.boolean(), business: z.boolean(),
  shippingTaxRate: z.string().regex(/^\d{1,2}(?:\.\d{1,2})?$/), currency: z.literal("INR"),
  bankReservationMinutes: z.number().int().min(5).max(10080).optional(),
  onlineReservationMinutes: z.number().int().min(5).max(180).optional(),
}).strict();
export const sellerInput = z.object({
  legalName: required(150), tradeName: text(150), gstRegistered: z.boolean(),
  gstin: z.string().trim().toUpperCase().max(15).nullable(), email: z.email().max(254),
  mobile: z.string().regex(/^\+91[6-9]\d{9}$/, "Use +91 followed by ten mobile digits."),
  registeredAddress: billingAddressInput, dispatchAddress: billingAddressInput,
}).strict().superRefine((seller, ctx) => {
  const issue = seller.gstRegistered
    ? seller.gstin ? gstinError(seller.gstin, seller.registeredAddress.stateCode) : "Seller GSTIN is required."
    : seller.gstin ? "Clear the GSTIN for an unregistered seller." : undefined;
  if (issue) ctx.addIssue({ code: "custom", path: ["gstin"], message: issue });
});
export const settingsInput = z.object({
  seller: sellerInput.nullable(), general: generalInput, zones: z.array(zoneInput).max(50),
  methods: z.array(methodInput).max(100), payments: z.array(paymentInput).max(5),
}).strict();
export type Settings = z.output<typeof settingsInput>;
export const defaults: Settings = {
  seller: null,
  general: { minimum: "0", maximum: null, expiresMinutes: 30, dispatch: "", backorders: false,
    individual: true, business: true, shippingTaxRate: "0", currency: "INR" },
  zones: [], methods: [], payments: [],
};
export const createInput = z.discriminatedUnion("source", [
  z.object({ source: z.literal("CART"), token: uuid, productIds: z.array(uuid).min(1).max(100),
    expected: z.array(z.object({ productId: uuid, quantity }).strict()).max(100).optional(),
  }).strict(),
  z.object({ source: z.literal("BUY_NOW"), token: uuid, productId: uuid, quantity }).strict(),
]);
export const addressSelection = z.object({ deliveryId: uuid }).strict();
export const billingSelection = z.union([
  z.object({ type: z.literal("INDIVIDUAL"), sameAsDelivery: z.literal(true), contact: individualBillingInput.omit({ address: true }) }).strict(),
  z.object({ type: z.literal("INDIVIDUAL"), sameAsDelivery: z.literal(false), individual: individualBillingInput }).strict(),
  z.object({ type: z.literal("BUSINESS"), profileId: uuid }).strict(),
]);
export const extraInput = z.object({
  purchaseOrder: text(80), project: text(100), department: text(100), remarks: text(500), deliveryInstructions: text(300),
}).strict();
export const detailsInput = z.object({
  deliveryId: uuid.optional(), billing: billingSelection.optional(), shippingId: uuid.optional(),
  payment: paymentType.optional(), extra: extraInput.optional(),
}).strict();
export type Details = z.output<typeof detailsInput>;
export const version = z.number().int().positive();
export const revision = z.string().regex(/^[a-f0-9]{64}$/);
