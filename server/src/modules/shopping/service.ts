import { Prisma, type PrismaClient } from "../../generated/prisma/client";
import { ApiError } from "../../utils/response";
import { publicCard } from "../products/presentation";
import { priceProduct, stockStatus } from "../products/pricing";
import { cardProduct, type CardProduct } from "../products/service";
import { maxItems, maxQuantity, type Action, type Entry } from "./schemas";

type Products = Map<string, CardProduct>;
const Decimal = Prisma.Decimal;
const zero = () => new Decimal(0);
const key = (row: Pick<Entry, "list" | "productId">) => row.list + row.productId;
const error = (message: string) => new ApiError(409, "SHOPPING_REJECTED", message);
const missing = () => new ApiError(404, "SHOPPING_ITEM_NOT_FOUND", "Shopping item was not found");
type CatalogFields = Pick<CardProduct, "active" | "status" | "brand" | "subcategory">;
export const visible = (p?: CatalogFields) => Boolean(p?.active && p.status === "PUBLISHED" && p.brand?.active &&
  p.subcategory?.active && p.subcategory.category.active);

type QuantityFields = Pick<CardProduct, "minOrder" | "increment" | "maxOrder" | "trackStock" | "quantity" | "allowBackorder">;
export function maximum(p: QuantityFields) {
  const cap = Math.min(p.maxOrder ?? maxQuantity, maxQuantity, p.trackStock && !p.allowBackorder ? p.quantity : maxQuantity);
  return cap < p.minOrder ? 0 : p.minOrder + Math.floor((cap - p.minOrder) / p.increment) * p.increment;
}

export function purchaseProblem(p: CardProduct | undefined, now: Date, quantity?: number) {
  if (!p || !visible(p)) return "This product is no longer listed.";
  if (p.rfqOnly) return "This product is available by request for quote.";
  if (!priceProduct(p, now)) return "This product does not have a purchase price.";
  const status = stockStatus(p);
  if (status === "OUT_OF_STOCK" || (!p.trackStock && status === "BACKORDER" && !p.allowBackorder) || maximum(p) === 0) {
    return "This product is currently out of stock.";
  }
  if (quantity === undefined) return null;
  if (quantity < p.minOrder) return "Minimum order quantity is " + p.minOrder + ".";
  if (quantity > maximum(p)) return "Maximum available order quantity is " + maximum(p) + ".";
  if ((quantity - p.minOrder) % p.increment !== 0) return "Increase quantities from the minimum in steps of " + p.increment + ".";
  return null;
}

async function productsFor(db: Prisma.TransactionClient, ids: string[]): Promise<Products> {
  const products = await db.product.findMany({ where: { id: { in: [...new Set(ids)] } }, include: cardProduct });
  return new Map(products.map(p => [p.id, p]));
}

export function purchaseState(entries: Entry[], products: Products, now = new Date(), notices: string[] = []) {
  let totalMrp = zero(), regularSubtotal = zero(), gross = zero(), gst = zero(), itemQuantity = 0, distinctProducts = 0;
  const gstBreakdown = new Map<string, Prisma.Decimal>();
  const items = entries.map(row => {
    const p = products.get(row.productId);
    const product = p && visible(p) ? publicCard(p, now) : null;
    const problem = row.list === "WISHLIST" ? purchaseProblem(p, now) : purchaseProblem(p, now, row.quantity);
    const price = product?.price;
    const subtotal = price && !problem ? new Decimal(price.final).mul(row.quantity) : null;
    if (row.list === "CART" && row.selected && subtotal && price && p) {
      const regular = priceProduct({ ...p, offerEnabled: false }, now)!;
      const lineGst = new Decimal(price.gst).mul(row.quantity);
      totalMrp = totalMrp.plus(new Decimal(price.mrp ?? regular.final).mul(row.quantity));
      regularSubtotal = regularSubtotal.plus(new Decimal(regular.final).mul(row.quantity));
      gross = gross.plus(subtotal);
      gst = gst.plus(lineGst);
      gstBreakdown.set(price.gstRate, (gstBreakdown.get(price.gstRate) ?? zero()).plus(lineGst));
      itemQuantity += row.quantity;
      distinctProducts += 1;
    }
    return {
      ...row, product, problem, maximum: p && visible(p) ? maximum(p) : 0,
      increment: p && visible(p) ? p.increment : 1, subtotal: subtotal?.toFixed(2) ?? null,
      priceChanged: row.lastPrice !== null && Boolean(price && row.lastPrice !== price.final),
    };
  });
  return {
    items, notices,
    cartCount: entries.reduce((sum, row) => sum + (row.list === "CART" ? row.quantity : 0), 0),
    wishlistCount: entries.filter(row => row.list === "WISHLIST").length,
    summary: {
      totalMrp: totalMrp.toFixed(2), regularSubtotal: regularSubtotal.toFixed(2),
      productDiscount: totalMrp.minus(regularSubtotal).toFixed(2), offerSavings: regularSubtotal.minus(gross).toFixed(2),
      savings: totalMrp.minus(gross).toFixed(2), subtotal: gross.minus(gst).toFixed(2), total: gross.toFixed(2),
      gst: gst.toFixed(2), gstBreakdown: [...gstBreakdown].map(([rate, amount]) => ({ rate, amount: amount.toFixed(2) })),
      itemQuantity, distinctProducts,
    },
  };
}

export function applyAction(entries: Entry[], action: Action, products: Products, now: Date) {
  const state = new Map(entries.map(row => [key(row), { ...row }]));
  const get = (list: Entry["list"], productId: string) => state.get(key({ list, productId }));
  function put(list: Entry["list"], productId: string, amount?: number, replace = false) {
    const p = products.get(productId);
    const old = get(list, productId);
    if (list === "WISHLIST" && old) return;
    if (!p || !visible(p)) throw error("This product is no longer listed.");
    if (!old && [...state.values()].filter(row => row.list === list).length >= maxItems) throw error("This list is full.");
    const quantity = list === "WISHLIST" ? 1 : replace ? amount! :
      (old?.quantity ?? 0) + (amount ?? (old ? p.increment : p.minOrder));
    if (list === "CART") {
      const problem = purchaseProblem(p, now, quantity);
      if (problem) throw error(problem);
    }
    state.set(key({ list, productId }), {
      list, productId, quantity, addedAt: old?.addedAt ?? now.toISOString(),
      selected: list === "CART" && (old?.selected ?? true),
      lastPrice: list === "CART" ? priceProduct(p, now)?.final ?? null : null,
    });
  }
  switch (action.type) {
    case "add": put(action.list, action.productId, action.quantity); break;
    case "quantity":
      if (!get("CART", action.productId)) throw missing();
      put("CART", action.productId, action.quantity, true);
      break;
    case "acknowledge": {
      const row = get("CART", action.productId);
      if (!row) throw missing();
      const p = products.get(row.productId);
      row.lastPrice = p ? priceProduct(p, now)?.final ?? null : null;
      break;
    }
    case "select":
      for (const productId of new Set(action.productIds)) {
        const row = get("CART", productId);
        if (!row) throw missing();
        row.selected = action.selected;
      }
      break;
    case "remove":
      for (const productId of action.productIds) state.delete(key({ list: action.list, productId }));
      break;
    case "transfer":
      if (action.from === action.to) throw error("Choose a different destination.");
      for (const productId of new Set(action.productIds)) {
        const source = get(action.from, productId);
        if (!source) throw missing();
        if (action.to === "SAVED") {
          if (get("SAVED", productId)?.quantity !== undefined) throw error("This product is already saved for later.");
          if ([...state.values()].filter(row => row.list === "SAVED").length >= maxItems) throw error("This list is full.");
          state.set(key({ list: "SAVED", productId }), { ...source, list: "SAVED", selected: false });
        } else {
          const p = products.get(productId);
          if (action.to === "CART" && action.from === "SAVED" && p) {
            const problem = purchaseProblem(p, now, source.quantity);
            if (problem) throw error(problem);
          }
          put(action.to, productId, action.from === "WISHLIST" ? undefined : source.quantity);
        }
        if (!action.keep) state.delete(key(source));
      }
  }
  return [...state.values()];
}

export function mergeEntries(existing: Entry[], incoming: Entry[], products: Products, now: Date) {
  let state = existing;
  const notices: string[] = [];
  for (const row of incoming) {
    const p = products.get(row.productId);
    const name = p?.name ?? "A saved product";
    const current = state.find(item => key(item) === key(row));
    if (row.list === "SAVED") {
      if (!current && p && state.filter(item => item.list === "SAVED").length < maxItems) {
        state = [...state, { ...row, selected: false, lastPrice: null }];
      } else if (!current) notices.push(name + " could not be saved for later.");
      continue;
    }
    try {
      if (row.list === "CART") {
        const problem = purchaseProblem(p, now);
        if (problem || !p) throw error(problem ?? "Product unavailable");
        const requested = (current?.quantity ?? 0) + row.quantity;
        const capped = Math.min(maximum(p), Math.max(p.minOrder, requested));
        const adjusted = p.minOrder + Math.floor((capped - p.minOrder) / p.increment) * p.increment;
        state = current
          ? applyAction(state, { type: "quantity", productId: row.productId, quantity: adjusted }, products, now)
          : applyAction(state, { type: "add", list: "CART", productId: row.productId, quantity: adjusted }, products, now);
        if (requested !== adjusted) notices.push(name + " quantity adjusted to " + adjusted + ".");
        if (!current && !row.selected) state = applyAction(state, { type: "select", productIds: [row.productId], selected: false }, products, now);
      } else {
        if (current) continue;
        if (!p) throw error("This product no longer exists.");
        if (state.filter(item => item.list === "WISHLIST").length >= maxItems) throw error("This list is full.");
        state = [...state, { ...row, quantity: 1, selected: false, lastPrice: null }];
      }
    } catch (cause) {
      if (!(cause instanceof ApiError)) throw cause;
      notices.push(name + " could not be merged. " + cause.message);
      if (row.list === "CART" && p && !state.some(item => item.productId === row.productId && item.list === "SAVED") &&
          state.filter(item => item.list === "SAVED").length < maxItems) {
        state = [...state, { ...row, list: "SAVED", selected: false, lastPrice: null }];
      }
    }
  }
  return { state, notices };
}

async function readEntries(tx: Prisma.TransactionClient, customerId: string): Promise<Entry[]> {
  return (await tx.shoppingItem.findMany({ where: { customerId }, orderBy: [{ addedAt: "desc" }, { productId: "asc" }] }))
    .map(({ productId, list, selected, quantity, addedAt, lastPrice }) => ({
      productId, list, selected, quantity, addedAt: addedAt.toISOString(), lastPrice: lastPrice?.toFixed(2) ?? null,
    }));
}

async function writeEntries(tx: Prisma.TransactionClient, customerId: string, previous: Entry[], updated: Entry[]) {
  const before = new Map(previous.map(row => [key(row), row]));
  const after = new Set(updated.map(key));
  const removed = previous.filter(row => !after.has(key(row))).map(({ productId, list }) => ({ productId, list }));
  if (removed.length) await tx.shoppingItem.deleteMany({ where: { customerId, OR: removed } });
  for (const row of updated) {
    const old = before.get(key(row));
    if (old && old.quantity === row.quantity && old.selected === row.selected && old.lastPrice === row.lastPrice) continue;
    const { productId, list, addedAt, ...change } = row;
    await tx.shoppingItem.upsert({
      where: { customerId_productId_list: { customerId, productId, list } },
      create: { customerId, productId, list, addedAt: new Date(addedAt), ...change }, update: change,
    });
  }
}

const actionIds = (action?: Action) => !action ? [] : "productId" in action ? [action.productId] : action.productIds;
async function recordAdditions(tx: Prisma.TransactionClient, candidates: string[], before: Entry[], after: Entry[]) {
  const old = new Map(before.filter(row => row.list === "CART").map(row => [row.productId, row.quantity]));
  const added = new Map(after.filter(row => row.list === "CART").map(row => [row.productId, row.quantity]));
  for (const productId of [...new Set(candidates)].sort()) {
    if ((added.get(productId) ?? 0) <= (old.get(productId) ?? 0)) continue;
    await tx.$executeRaw`INSERT INTO "CartAddition" ("productId", "count") VALUES (${productId}::uuid, 1)
      ON CONFLICT ("productId") DO UPDATE SET "count" = "CartAddition"."count" + 1`;
  }
}
export async function guestShopping(db: PrismaClient, rows: Entry[], action?: Action) {
  const now = new Date();
  const products = await productsFor(db, [...rows.map(row => row.productId), ...actionIds(action)]);
  return purchaseState(action ? applyAction(rows, action, products, now) : rows, products, now);
}

export async function accountShopping(db: PrismaClient, customerId: string, action?: Action, incoming?: { token: string; entries: Entry[] }) {
  if (!action && !incoming) return guestShopping(db, await readEntries(db, customerId));
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${customerId}::uuid FOR UPDATE`;
    const rows = await readEntries(tx, customerId);
    const now = new Date();
    const products = await productsFor(tx, [...rows.map(row => row.productId), ...actionIds(action), ...(incoming?.entries.map(row => row.productId) ?? [])]);
    if (incoming) {
      const where = { customerId_token: { customerId, token: incoming.token } };
      const prior = await tx.shoppingMerge.findUnique({ where });
      if (prior) return purchaseState(rows, products, now, prior.notices);
      const { state, notices } = mergeEntries(rows, incoming.entries, products, now);
      await writeEntries(tx, customerId, rows, state);
      await recordAdditions(tx, incoming.entries.filter(row => row.list === "CART").map(row => row.productId), rows, state);
      await tx.shoppingMerge.create({ data: { customerId, token: incoming.token, notices } });
      return purchaseState(state, products, now, notices);
    }
    const state = applyAction(rows, action!, products, now);
    await writeEntries(tx, customerId, rows, state);
    if (action?.type === "add" && action.list === "CART") await recordAdditions(tx, [action.productId], rows, state);
    if (action?.type === "transfer" && action.to === "CART") await recordAdditions(tx, action.productIds, rows, state);
    return purchaseState(state, products, now);
  }, { timeout: 45000 });
}

export async function shoppingMetrics(db: PrismaClient) {
  const [cart, wishlist, additions] = await Promise.all([
    db.shoppingItem.findMany({ where: { list: "CART" }, include: { product: { include: cardProduct } } }),
    db.shoppingItem.groupBy({ by: ["productId"], where: { list: "WISHLIST" }, _count: { productId: true } }),
    db.cartAddition.findMany({ orderBy: [{ count: "desc" }, { productId: "asc" }], take: 5 }),
  ]);
  const wishCount = wishlist.reduce((sum, item) => sum + item._count.productId, 0);
  const now = new Date();
  let estimated = zero();
  for (const row of cart) {
    if (!purchaseProblem(row.product, now, row.quantity)) estimated = estimated.plus(new Decimal(priceProduct(row.product, now)!.final).mul(row.quantity));
  }
  const top = (pairs: [string, number][]) => pairs.sort((a, b) => b[1] - a[1]).slice(0, 5);
  const topCart = additions.map(({ productId, count }): [string, number] => [productId, count]);
  const topWish = top(wishlist.map(row => [row.productId, row._count.productId]));
  const names = await db.product.findMany({ where: { id: { in: [...topCart, ...topWish].map(([id]) => id) } }, select: { id: true, name: true } });
  const named = (rows: [string, number][]) => rows.map(([id, count]) => ({ id, count, name: names.find(x => x.id === id)?.name ?? "Unavailable product" }));
  return {
    customers: new Set(cart.map(row => row.customerId)).size, cartItems: cart.length, wishCount, estimated: estimated.toFixed(2),
    topCart: named(topCart), topWishlist: named(topWish),
  };
}
