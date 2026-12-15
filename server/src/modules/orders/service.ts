import type { Prisma, PrismaClient } from "../../generated/prisma/client";
import { ApiError } from "../../utils/response";
import { evaluate, readSettings } from "../checkout/service";
import { amount, calculateTax, taxTreatment } from "../checkout/pricing";
import { cardProduct } from "../products/service";
import { priceProduct } from "../products/pricing";
import { accountShopping } from "../shopping/service";
import { lockedProducts, stockWrite, transaction, type Tx } from "./inventory";

export const orderInclude = {
  items: { orderBy: { productId: "asc" } },
  history: { orderBy: { createdAt: "asc" } },
} satisfies Prisma.OrderInclude;
type StoredOrder = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;
const conflict = (message: string) => new ApiError(409, "ORDER_CONFLICT", message);
export const missing = () => new ApiError(404, "ORDER_NOT_FOUND", "The order could not be found.");
const json = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value));
const ownerLock = (tx: Tx, id: string) => tx.$queryRaw`SELECT id FROM "User" WHERE id = ${id}::uuid FOR UPDATE`;
const orderLock = (tx: Tx, id: string) => tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${id}::uuid FOR UPDATE`;
const checkoutInclude = { items: { include: { product: { include: cardProduct } }, orderBy: { productId: "asc" } } } as const;
const indiaYear = new Intl.DateTimeFormat("en-IN", { year: "numeric", timeZone: "Asia/Kolkata" });
export function orderNumber(year: number, counter: number) {
  return "VEY-ORD-" + year + "-" + String(counter).padStart(6, "0");
}
export const shipmentNumber = (number: string) => number.replace("-ORD-", "-SHP-");

export function present(row: StoredOrder, admin = false) {
  const { customerId, checkoutId, operations, ...order } = row;
  void customerId;
  void checkoutId;
  return { ...order, payable: order.payable.toFixed(2), paid: order.paid.toFixed(2),
    ...(admin ? { operations } : {}),
    shipment: publicShipment(operations, order.number),
    outstanding: ["CANCELLED","EXPIRED","REJECTED"].includes(order.status) || order.fulfillment === "RETURNED" ? "0.00" : order.payable.minus(order.paid).toFixed(2),
    history: order.history.filter(entry => admin || entry.customerVisible).map(({ status, previous, reason, actorType, createdAt }) => ({ status, previous, reason, actorType, createdAt })),
    items: order.items.map(item => {
      const { imagePaths, images, ...snapshot } = item.snapshot as { imagePaths?: string[]; images?: { alt: string; url: string }[] };
      const base = (admin ? "/admin/orders/" : "/orders/") + row.number + "/images/" + item.id + "/";
      return { ...item, snapshot: { ...snapshot, images: (images ?? []).map((image, index) => ({
        ...image, url: imagePaths?.[index] ? base + index : image.url,
      })) } };
    }),
  };
}
function publicShipment(operations: Prisma.JsonValue, number: string) {
  const entry = (operations as { shipment?: { method?: string; carrier?: string; tracking?: string; consignment?: string; expected?: string; count?: number;
    pickupHours?: string; pickupInstructions?: string } }).shipment;
  return entry ? { number: shipmentNumber(number), method: entry.method, carrier: entry.carrier, tracking: entry.tracking,
    consignment: entry.consignment, expected: entry.expected, count: entry.count,
    ...(entry.method === "PICKUP" ? {pickupHours: entry.pickupHours, pickupInstructions: entry.pickupInstructions} : {}) } : null;
}
export function cancellationProblem(order: Pick<StoredOrder, "status" | "paid" | "paymentStatus" | "fulfillment">) {
  if (order.status !== "PLACED" && order.status !== "PENDING_PAYMENT") return "This order is already closed.";
  if (order.paid.gt(0) || order.paymentStatus === "PAID") return "A paid order needs manual cancellation and refund review.";
  if (!["UNFULFILLED", "ALLOCATED"].includes(order.fulfillment)) return "This order has progressed beyond cancellation.";
  return null;
}
export async function orderByNumber(db: Tx, number: string, customerId?: string) {
  const row = await db.order.findFirst({ where: { number, ...(customerId ? { customerId } : {}) }, include: orderInclude });
  if (!row) throw missing();
  return row;
}

export type Placement = { checkoutId: string; revision: string; key: string };
export function placeOrder(db: PrismaClient, customerId: string, input: Placement) {
  return transaction(db, async tx => {
    await ownerLock(tx, customerId);
    const fingerprint = input.checkoutId + ":" + input.revision;
    const previous = await tx.orderRequest.findUnique({
      where: { customerId_key: { customerId, key: input.key } },
      include: { order: { include: orderInclude } },
    });
    if (previous) {
      if (previous.fingerprint !== fingerprint) throw conflict("That request key was already used for different checkout details.");
      return present(previous.order);
    }
    const condition = { id: input.checkoutId, customerId };
    const existing = await tx.order.findFirst({ where: { checkoutId: input.checkoutId, customerId }, include: orderInclude });
    if (existing) {
      if ((existing.snapshot as { revision?: string }).revision !== input.revision) throw conflict("This checkout was already used for an order.");
      await tx.orderRequest.create({ data: { customerId, key: input.key, fingerprint, orderId: existing.id } });
      return present(existing);
    }
    const checkout = await tx.checkoutSession.findFirst({ where: condition, include: { items: true } });
    if (!checkout) throw new ApiError(404, "CHECKOUT_NOT_FOUND", "This checkout could not be found.");
    await lockedProducts(tx, checkout.items.map(row => row.productId));
    await tx.$queryRaw`SELECT id FROM "CommerceSettings" WHERE id = 'default' FOR SHARE`;
    const row = await tx.checkoutSession.findFirstOrThrow({ where: condition, include: checkoutInclude });
    const now = new Date();
    const { value: settings } = await readSettings(tx);
    const quote = await evaluate(tx, row, settings, now);
    if (quote.status === "EXPIRED") throw new ApiError(410, "CHECKOUT_EXPIRED", "This checkout expired.");
    if (quote.status !== "READY_FOR_ORDER" || quote.revision !== input.revision || quote.priceChanged || quote.problems.length) {
      throw conflict(quote.problems[0] ?? "Review the current checkout and acknowledge any changes before placing the order.");
    }
    if (!quote.delivery || !quote.billing || !quote.shipping || !settings.seller) throw conflict("Checkout information is incomplete.");
    const payment = quote.payments.find(item => item.type === quote.details.payment && item.operational);
    if (!payment || (payment.type !== "BANK_TRANSFER" && payment.type !== "COD")) {
      throw conflict("Select an operational payment method. Contact sales if none is available.");
    }
    const treatment = taxTreatment(settings, quote.delivery.stateCode, quote.billing.stateCode, quote.shipping.pickup);
    if (treatment.problem) throw conflict(treatment.problem);
    const bank = payment.type === "BANK_TRANSFER";
    const due = bank ? new Date(now.getTime() + (settings.general.bankReservationMinutes ?? 1440) * 60000) : null;
    const year = Number(indiaYear.format(now));
    const sequence = await tx.$queryRaw<{ value: number }[]>`INSERT INTO "OrderSequence" (year,value) VALUES (${year},1)
      ON CONFLICT (year) DO UPDATE SET value="OrderSequence".value+1 RETURNING value`;
    const number = orderNumber(year, sequence[0].value);
    const status = bank ? "PENDING_PAYMENT" : "PLACED";
    const order = await tx.order.create({
      data: {
        number, customerId, checkoutId: row.id, source: row.source, purchaseType: quote.billing.type,
        status, paymentStatus: bank ? "PENDING" : "PENDING_COLLECTION", fulfillment: bank ? "UNFULFILLED" : "ALLOCATED",
        paymentMethod: payment.type, payable: amount(quote.summary.payable), paymentDue: due, placedAt: now,
        snapshot: json({ revision: quote.revision, currency: "INR", delivery: quote.delivery, billing: quote.billing,
          shipping: quote.shipping, seller: settings.seller, summary: quote.summary, extra: quote.details.extra ?? null,
          placeOfSupply: treatment.destination, taxes: treatment.kinds,
          paymentInstructions: bank ? settings.payments.find(method => method.type === payment.type)?.instructions : null }),
        history: { create: { status, reason: bank ? "Awaiting bank transfer verification." : "Cash on delivery order placed.", actor: customerId, actorType: "CUSTOMER" } },
      },
    });
    for (const { product, quantity } of row.items) {
      const price = priceProduct(product, now)!;
      const regular = priceProduct({ ...product, offerEnabled: false }, now)!;
      const tax = calculateTax(amount(price.effective).mul(quantity), product.gstRate, product.priceIncludesGst, treatment.kinds ?? []);
      const held = product.trackStock ? Math.min(quantity, product.quantity) : 0;
      const backordered = product.trackStock ? quantity - held : 0;
      if (backordered && !(bank && product.allowBackorder && settings.general.backorders)) throw conflict("Available inventory changed.");
      const publicProduct = quote.products.find(p => p.product.id === product.id)!.product;
      await tx.orderItem.create({
        data: { orderId: order.id, productId: product.id, quantity, held, backordered,
          holdStatus: product.trackStock ? bank ? "ACTIVE" : "CONVERTED" : null,
          expiresAt: due, convertedAt: !bank && product.trackStock ? now : null,
          snapshot: json({
            name: product.name, slug: product.slug, sku: product.sku, mpn: product.mpn, unit: product.unit, hsn: product.hsn,
            description: product.shortDescription, images: publicProduct.images, imagePaths: product.images.map(image => image.path),
            brand: product.brand?.name, category: product.subcategory?.category.name, subcategory: product.subcategory?.name,
            price, regular: regular.final, warranty: [product.warrantyType, product.warrantyDuration, product.warrantyDescription],
            taxable: tax.taxable.toFixed(2), gst: tax.gst.toFixed(2), total: tax.total.toFixed(2),
            taxes: tax.taxes.map(part => ({ ...part, value: part.value.toFixed(2) })),
          }),
        },
      });
      if (product.trackStock) await stockWrite(tx, product.id, {
        quantity: { decrement: held }, backordered: { increment: backordered },
        ...(bank ? { reserved: { increment: held } } : { allocated: { increment: held } }),
      }, { type: bank ? "RESERVATION" : "ALLOCATION", quantity: held, orderId: order.id, reference: number, reason: "Order placed", actor: customerId });
      if (row.source === "CART") {
        const where = { customerId_productId_list: { customerId, productId: product.id, list: "CART" as const } };
        const cart = await tx.shoppingItem.findUnique({ where });
        if (cart && cart.quantity <= quantity) await tx.shoppingItem.delete({ where });
        else if (cart) await tx.shoppingItem.update({ where, data: { quantity: { decrement: quantity } } });
      }
    }
    await tx.checkoutSession.update({ where: { id: row.id }, data: { status: "CONSUMED", version: { increment: 1 } } });
    await tx.orderRequest.create({ data: { customerId, key: input.key, orderId: order.id, fingerprint } });
    return present(await orderByNumber(tx, number, customerId));
  });
}

function closeOrder(db: PrismaClient, id: string, customerId: string | undefined, reason: string, expire = false) {
  return transaction(db, async tx => {
    await orderLock(tx, id);
    const row = await tx.order.findFirst({ where: { id, ...(customerId ? { customerId } : {}) }, include: orderInclude });
    if (!row) throw missing();
    const expected = expire ? "EXPIRED" : "CANCELLED";
    if (row.status === expected || (expire && (row.status !== "PENDING_PAYMENT" || !row.paymentDue || row.paymentDue > new Date() || row.paid.gt(0)))) {
      return present(row);
    }
    const problem = cancellationProblem(row);
    if (problem) { if (expire) return present(row); throw conflict(problem); }
    await lockedProducts(tx, row.items.map(item => item.productId));
    const now = new Date();
    for (const item of row.items) {
      if (item.holdStatus !== "ACTIVE" && item.holdStatus !== "CONVERTED") continue;
      const active = item.holdStatus === "ACTIVE";
      await stockWrite(tx, item.productId, {
        quantity: { increment: item.held }, backordered: { decrement: item.backordered },
        ...(active ? { reserved: { decrement: item.held } } : { allocated: { decrement: item.held } }),
      }, { type: expire ? "RESERVATION_EXPIRATION" : active ? "RESERVATION_RELEASE" : "ALLOCATION_RELEASE",
        quantity: item.held, orderId: id, reference: row.number, reason, actor: customerId ?? null });
      await tx.orderItem.update({ where: { id: item.id }, data: { holdStatus: expire ? "EXPIRED" : "RELEASED", releasedAt: now } });
    }
    return present(await tx.order.update({ where: { id }, include: orderInclude, data: {
      status: expected, fulfillment: "CANCELLED", closedAt: now,
      history: { create: { previous: row.status, status: expected, reason, actor: customerId, actorType: expire ? "SYSTEM" : "CUSTOMER" } },
    } }));
  });
}
export async function cancelOrder(db: PrismaClient, number: string, customerId: string, reason: string) {
  const row = await orderByNumber(db, number, customerId);
  return closeOrder(db, row.id, customerId, reason);
}
export async function expireOrders(db: PrismaClient) {
  const due = await db.order.findMany({ where: { status: "PENDING_PAYMENT", paymentStatus: "PENDING", paid: 0, paymentDue: { lte: new Date() } },
    select: { id: true }, orderBy: [{ paymentDue: "asc" }, { id: "asc" }], take: 50 });
  for (const row of due) await closeOrder(db, row.id, undefined, "The payment deadline passed.", true);
  return due.length;
}

// Future verified payment workflows must call this inside their payment transaction.
export async function allocateVerifiedReservation(tx: Tx, orderId: string, now = new Date()) {
  await orderLock(tx, orderId);
  const order = await tx.order.findUnique({ where: { id: orderId }, include: orderInclude });
  if (!order) throw missing();
  if (order.status === "PLACED" && order.paymentStatus === "PAID") return;
  if (order.status !== "PENDING_PAYMENT" || order.paymentStatus !== "PAID" || order.paid.lt(order.payable) ||
      !order.paymentDue || order.paymentDue <= now) throw conflict("The payment reservation requires manual reconciliation.");
  const active = order.items.filter(item => item.holdStatus === "ACTIVE");
  await lockedProducts(tx, active.map(item => item.productId));
  for (const item of active) {
    await stockWrite(tx, item.productId, { reserved: { decrement: item.held }, allocated: { increment: item.held } },
      { type: "ALLOCATION", quantity: item.held, orderId, reference: order.number, reason: "Verified payment reservation converted", actor: null });
    await tx.orderItem.update({ where: { id: item.id }, data: { holdStatus: "CONVERTED", convertedAt: now } });
  }
  await tx.order.update({ where: { id: orderId }, data: {
    status: "PLACED", fulfillment: "ALLOCATED",
    history: { create: { previous: order.status, status: "PLACED", reason: "Verified payment reservation converted", actorType: "SYSTEM" } },
  } });
}
export async function buyAgain(db: PrismaClient, number: string, customerId: string) {
  const row = await orderByNumber(db, number, customerId);
  const unavailable: string[] = [];
  let added = 0;
  for (const item of row.items) {
    try {
      await accountShopping(db, customerId, { type: "add", list: "CART", productId: item.productId, quantity: item.quantity });
      added++;
    } catch (error) {
      if (!(error instanceof ApiError) || ![404, 409].includes(error.status)) throw error;
      unavailable.push(String((item.snapshot as { name?: string }).name ?? "Product") + ": " + error.message);
    }
  }
  return { added, unavailable };
}
