import { createHash } from "node:crypto";
import { env } from "../../config/env";
import type { Prisma, PrismaClient } from "../../generated/prisma/client";
import { ApiError } from "../../utils/response";
import { ownedAddress, ownedBusiness, withoutOwner } from "../customer-account/service";
import { gstinError } from "../customer-account/validation";
import { publicCard } from "../products/presentation";
import { cardProduct } from "../products/service";
import { stockStatus } from "../products/pricing";
import { maximum, purchaseProblem } from "../shopping/service";
import { amount, calculateTax, quoteProducts, shippingOptions, taxTreatment, totals, within } from "./pricing";
import { defaults, detailsInput, settingsInput, type Details, type Settings, type createInput } from "./validation";
import type { z } from "zod";

type Tx = Prisma.TransactionClient;
const settingsId = "default";
const missing = () => new ApiError(404, "CHECKOUT_NOT_FOUND", "Checkout session was not found.");
const conflict = (message: string) => new ApiError(409, "CHECKOUT_CONFLICT", message);
const lockCustomer = (tx: Tx, customerId: string) =>
  tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${customerId}::uuid FOR UPDATE`;
const include = { items: { include: { product: { include: cardProduct } }, orderBy: { productId: "asc" } } } as const;
type Session = Prisma.CheckoutSessionGetPayload<{ include: typeof include }>;
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

export async function readSettings(db: Tx) {
  const row = await db.commerceSettings.findUnique({ where: { id: settingsId } });
  return { value: row ? settingsInput.parse(row.settings) : defaults, version: row?.version ?? 0, updatedAt: row?.updatedAt ?? null, actorId: row?.actorId ?? null };
}

export function changeSettings(db: PrismaClient, actorId: string, version: number, transform: (value: Settings) => Settings) {
  return db.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(28741008)`;
    const existing = await readSettings(tx);
    if (existing.version !== version) throw conflict("Commerce settings changed. Reload before saving.");
    const value = settingsInput.parse(transform(existing.value));
    if (new Set(value.zones.map(x => x.id)).size !== value.zones.length ||
        new Set(value.methods.map(x => x.id)).size !== value.methods.length ||
        new Set(value.payments.map(x => x.type)).size !== value.payments.length ||
        value.methods.some(method => !value.zones.some(zone => zone.id === method.zoneId))) {
      throw conflict("Each delivery method needs an existing zone and configuration identifiers must be unique.");
    }
    if ([value.general, ...value.methods, ...value.payments].some(rule => rule.maximum !== null && amount(rule.minimum).gt(rule.maximum))) {
      throw conflict("A maximum order value must be at least its minimum.");
    }
    const row = await tx.commerceSettings.upsert({
      where: { id: settingsId },
      create: { id: settingsId, actorId, settings: value },
      update: { actorId, settings: value, version: { increment: 1 } },
    });
    return { value, version: row.version, updatedAt: row.updatedAt, actorId };
  });
}

const rowsFor = (tx: Tx, customerId: string, id: string) => tx.checkoutSession.findFirst({ where: { id, customerId }, include });
async function billingDetails(tx: Tx, customerId: string, billing: Details["billing"], delivery: Awaited<ReturnType<typeof ownedAddress>>) {
  if (!billing) return null;
  if (billing.type === "BUSINESS") {
    const profile = await ownedBusiness(tx, customerId, billing.profileId);
    return profile ? { type: billing.type, stateCode: profile.billingStateCode, profile: withoutOwner(profile) } : null;
  }
  if (billing.sameAsDelivery) return delivery ? { type: billing.type, stateCode: delivery.stateCode, contact: billing.contact, address: withoutOwner(delivery) } : null;
  const { address, ...contact } = billing.individual;
  if (address.mode === "manual") return { type: billing.type, stateCode: address.details.stateCode, contact, address: address.details };
  const saved = await ownedAddress(tx, customerId, address.id);
  return saved ? { type: billing.type, stateCode: saved.stateCode, contact, address: withoutOwner(saved) } : null;
}

export async function evaluate(tx: Tx, session: Session, settings: Settings, now = new Date()) {
  const details = detailsInput.parse(session.details);
  const delivery = details.deliveryId ? await ownedAddress(tx, session.customerId, details.deliveryId) : null;
  const billing = await billingDetails(tx, session.customerId, details.billing, delivery);
  const problems: string[] = [];
  const products = session.items.map(row => {
    const p = row.product;
    const problem = purchaseProblem(p, now, row.quantity) ??
      (!settings.general.backorders && (stockStatus(p) === "BACKORDER" ||
        (p.trackStock && row.quantity > p.quantity)) ? "Backorders are disabled for checkout." : null);
    if (problem) problems.push(p.name + ": " + problem);
    return { product: publicCard(p, now), quantity: row.quantity, problem, increment: p.increment,
      maximum: maximum({ ...p, allowBackorder: settings.general.backorders && p.allowBackorder }) };
  });
  const eligible = new Set(products.filter(row => !row.problem).map(row => row.product.id));
  const lines = quoteProducts(session.items.filter(row => eligible.has(row.productId)), now);
  const subtotal = lines.reduce((sum, line) => sum.plus(line.current.taxable), amount());
  if (!session.items.length) problems.push("Select an eligible product to continue.");
  if (!within(subtotal, settings.general)) problems.push("The taxable subtotal is outside the configured order value limits.");
  if (!delivery) problems.push("Select a saved delivery address.");
  if (!billing) problems.push("Select valid billing information.");
  if (billing?.type === "INDIVIDUAL" && !settings.general.individual) problems.push("Individual purchases are unavailable.");
  if (billing?.type === "BUSINESS" && !settings.general.business) problems.push("Business purchases are unavailable.");
  if (billing && "profile" in billing && billing.profile?.gstin) {
    const issue = gstinError(billing.profile.gstin, billing.stateCode);
    if (issue) problems.push(issue);
  }
  const available = delivery ? shippingOptions(settings, delivery, subtotal) : [];
  const shipping = available.find(method => method.id === details.shippingId) ?? null;
  if (delivery && !available.length) problems.push("Delivery is currently unavailable for this location. Please contact our sales team.");
  else if (available.length && !shipping) problems.push("Select an available delivery method.");
  const treatment = taxTreatment(settings, delivery?.stateCode, billing?.stateCode, shipping?.pickup);
  if (treatment.problem) problems.push(treatment.problem);
  const shippingRate = shipping && amount(shipping.charge).gt(0) ? settings.general.shippingTaxRate : "0";
  if (settings.seller && !settings.seller.gstRegistered &&
      (lines.some(line => line.basis.rate.gt(0)) || amount(shippingRate).gt(0))) {
    problems.push("This seller is unregistered and the quote contains taxable items or shipping. Contact sales for manual review.");
  }
  const baseSummary = totals(lines, shipping?.charge ?? "0", shippingRate, treatment.kinds ?? []);
  const cod = settings.payments.find(method=>method.type==="COD");
  const fee = calculateTax(amount(details.payment==="COD"?cod?.fee??"0":"0"), amount(details.payment==="COD"?cod?.feeTaxRate??"0":"0"), false, treatment.kinds??[]);
  if (settings.seller && !settings.seller.gstRegistered && fee.gst.gt(0)) problems.push("COD fee tax requires manual seller review.");
  const summary = { ...baseSummary,codFee:fee.taxable.toFixed(2),codFeeTax:fee.gst.toFixed(2),
    codFeeTaxBreakdown:fee.taxes.map(row=>({...row,value:row.value.toFixed(2)})),
    ...(fee.total.gt(0)?{payable:amount(baseSummary.payable).plus(fee.total).toFixed(2),totalTax:amount(baseSummary.totalTax).plus(fee.gst).toFixed(2)}:{}) };
  const payments = settings.payments.filter(payment => payment.active && within(subtotal, payment) &&
    (env.NODE_ENV !== "production" || payment.type === "COD") &&
    (!payment.states.length || Boolean(delivery && payment.states.includes(delivery.stateCode))) &&
    (!payment.shippingIds?.length || Boolean(shipping && payment.shippingIds.includes(shipping.id))))
    .sort((a, b) => a.priority - b.priority || a.type.localeCompare(b.type))
    .map(({ type, name, acceptOrders, verifiedInstructions, instructions, zoneIds, excludedProductIds, reviewAbove }) => ({
      manualReview: type==="COD" && reviewAbove!=null && subtotal.gte(reviewAbove),
      type, name, operational: Boolean(acceptOrders) && (type === "BANK_TRANSFER" ? Boolean(verifiedInstructions && instructions) :
        type === "COD" && Boolean(shipping &&
          (!zoneIds?.length || zoneIds.includes(settings.methods.find(method=>method.id===shipping.id)?.zoneId??"")) &&
          session.items.every(item => !excludedProductIds?.includes(item.productId) &&
            item.product.trackStock && item.product.quantity >= item.quantity))),
    }));
  if (details.payment && !payments.some(payment => payment.type === details.payment && payment.operational)) {
    problems.push("Clear or change the payment preference, which is unavailable for this checkout.");
  }
  const pricingKey = hash(lines.map(line => [line.id, line.unit, line.regularUnit, line.price.mrp, line.price.gstRate, line.price.priceIncludesGst]));
  const revision = hash({ summary, pricingKey, delivery, billing, shipping, details, problems });
  const totalKey = hash(summary);
  const stored = session.pricing as { revision?: string; totalKey?: string } | null;
  const priceChanged = Boolean(session.reviewed && session.reviewed !== pricingKey)
    || Boolean(stored?.totalKey && stored.totalKey !== totalKey)
    || (session.status === "READY_FOR_ORDER" && stored?.revision !== revision);
  const expired = session.status === "EXPIRED" || session.expiresAt <= now;
  return {
    id: session.id, version: session.version, source: session.source, status: session.status === "CANCELLED" || session.status === "CONSUMED" ? session.status :
      expired ? "EXPIRED" : session.status === "READY_FOR_ORDER" && (problems.length || priceChanged) ? "ACTIVE" : session.status,
    expiresAt: session.expiresAt, details, delivery: delivery ? withoutOwner(delivery) : null, billing,
    products: products.map(row => {
      const line = lines.find(value => value.id === row.product.id);
      return { ...row, dispatch: row.product.dispatch || settings.general.dispatch || null,
        regularUnit: line?.regularUnit ?? null, subtotal: line?.current.total.toFixed(2) ?? null };
    }),
    shipping, available, payments, summary, problems, revision, pricingKey, totalKey, priceChanged,
  };
}

async function view(tx: Tx, row: Session, now = new Date()) {
  return evaluate(tx, row, (await readSettings(tx)).value, now);
}

export async function getCheckout(db: PrismaClient, customerId: string, id: string) {
  const row = await rowsFor(db, customerId, id);
  if (!row) throw missing();
  return view(db, row);
}

export function createCheckout(db: PrismaClient, customerId: string, input: z.output<typeof createInput>) {
  return db.$transaction(async tx => {
    await lockCustomer(tx, customerId);
    const existing = await tx.checkoutSession.findUnique({ where: { customerId_token: { customerId, token: input.token } }, include });
    if (existing) return view(tx, existing);
    const now = new Date();
    const { value: settings } = await readSettings(tx);
    const candidates = input.source === "BUY_NOW" ? [{ productId: input.productId, quantity: input.quantity }] :
      await tx.shoppingItem.findMany({
        where: { customerId, list: "CART", selected: true, productId: { in: input.productIds } }, select: { productId: true, quantity: true },
      });
    const products = await tx.product.findMany({ where: { id: { in: candidates.map(row => row.productId) } }, include: cardProduct });
    if (input.source === "CART" && input.expected?.some(item => !candidates.some(row => row.productId === item.productId && row.quantity === item.quantity))) {
      throw conflict("The cart selection or quantities changed. Review your cart before starting checkout again.");
    }
    const valid = candidates.filter(row => {
      const p = products.find(product => product.id === row.productId);
      const issue = purchaseProblem(p, now, row.quantity);
      const backorder = p && !settings.general.backorders && (stockStatus(p) === "BACKORDER" || (p.trackStock && row.quantity > p.quantity));
      if ((issue || backorder) && input.source === "BUY_NOW") throw conflict(issue ?? "Backorders are disabled for checkout.");
      return !issue && !backorder;
    });
    if (!valid.length) throw conflict("No eligible cart products are selected.");
    if (valid.length < new Set(input.source === "CART" ? input.productIds : [input.productId]).size) {
      throw conflict("Some selected products are unavailable or changed. Review your cart and try again.");
    }
    const address = await tx.customerAddress.findFirst({ where: { customerId, defaultDelivery: true }, select: { id: true } });
    const row = await tx.checkoutSession.create({
      data: { customerId, source: input.source, token: input.token, expiresAt: new Date(now.getTime() + settings.general.expiresMinutes * 60_000),
        details: address ? { deliveryId: address.id } : {}, items: { createMany: { data: valid } } }, include,
    });
    const response = await evaluate(tx, row, settings, now);
    await tx.checkoutSession.update({ where: { id: row.id }, data: {
      reviewed: response.pricingKey, pricing: { revision: response.revision, totalKey: response.totalKey, summary: response.summary },
    } });
    return response;
  });
}

type Update = { details?: Partial<Details>; quantity?: number; review?: { revision: string; acceptChanges: boolean }; cancel?: boolean };
export function updateCheckout(db: PrismaClient, customerId: string, id: string, version: number, update: Update) {
  return db.$transaction(async tx => {
    await lockCustomer(tx, customerId);
    let row = await rowsFor(tx, customerId, id);
    if (!row) throw missing();
    if (row.version !== version) throw conflict("Checkout changed in another window. Reload and try again.");
    const now = new Date();
    if (row.expiresAt <= now || row.status === "EXPIRED") throw new ApiError(410, "CHECKOUT_EXPIRED", "This checkout expired. Start a new checkout.");
    if (row.status === "CANCELLED" || row.status === "CONSUMED") throw conflict("This checkout has already been closed.");
    if (update.cancel) {
      const cancelled = await tx.checkoutSession.update({ where: { id }, data: { status: "CANCELLED", version: { increment: 1 } }, include });
      return view(tx, cancelled, now);
    }
    const settings = (await readSettings(tx)).value;
    if (update.quantity !== undefined) {
      if (row.source !== "BUY_NOW" || row.items.length !== 1) throw conflict("Change cart quantities in the shopping cart.");
      const item = row.items[0];
      const problem = purchaseProblem(item.product, now, update.quantity);
      if (problem) throw conflict(problem);
      if (!settings.general.backorders && (stockStatus(item.product) === "BACKORDER" ||
          (item.product.trackStock && update.quantity > item.product.quantity))) throw conflict("Backorders are disabled for checkout.");
      await tx.checkoutItem.update({ where: { sessionId_productId: { sessionId: id, productId: item.productId } }, data: { quantity: update.quantity } });
      row = { ...row, items: [{ ...item, quantity: update.quantity }] };
    }
    const details = { ...detailsInput.parse(row.details), ...update.details };
    if (update.details && "payment" in update.details && !update.details.payment) delete details.payment;
    if (update.details?.deliveryId) {
      if (!await ownedAddress(tx, customerId, update.details.deliveryId)) throw missing();
      delete details.shippingId;
      delete details.payment;
    }
    const draft = { ...row, details };
    const snapshot = await evaluate(tx, draft, settings, now);
    if (update.details?.billing && !snapshot.billing) throw missing();
    if (update.details?.shippingId && !snapshot.shipping) throw conflict("This delivery method is unavailable for your address and subtotal.");
    if (update.details?.payment && !snapshot.payments.some(method => method.type === update.details?.payment && method.operational)) throw conflict("This payment preference is unavailable.");
    const review = update.review;
    if (review) {
      if (review.revision !== snapshot.revision) throw conflict("Prices or checkout details changed. Reload the latest quote.");
      if (snapshot.problems.length) throw conflict(snapshot.problems[0]);
      if (snapshot.priceChanged && !review.acceptChanges) throw conflict("Acknowledge the current price before continuing.");
    }
    const saved = await tx.checkoutSession.update({
      where: { id }, include, data: {
        details, pricing: { revision: snapshot.revision, totalKey: snapshot.totalKey, summary: snapshot.summary }, version: { increment: 1 },
        status: review ? "READY_FOR_ORDER" : "ACTIVE", ...(review ? { reviewed: snapshot.pricingKey } : {}),
      },
    });
    return evaluate(tx, saved, settings, now);
  });
}
