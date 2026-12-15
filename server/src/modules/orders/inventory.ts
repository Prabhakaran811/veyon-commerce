import { Prisma, type PrismaClient, type Product } from "../../generated/prisma/client";
import { ApiError } from "../../utils/response";
import { lockProduct } from "../products/service";

export type Tx = Prisma.TransactionClient;
export const balances = (p: Pick<Product, "quantity" | "reserved" | "allocated" | "backordered">) => ({
  onHand: p.quantity + p.reserved + p.allocated, available: p.quantity,
  reserved: p.reserved, allocated: p.allocated, backordered: p.backordered,
});
export async function lockedProducts(tx: Tx, ids: string[]) {
  for (const id of [...new Set(ids)].sort()) await lockProduct(tx, id);
}
export function transaction<T>(db: PrismaClient, run: (tx: Tx) => Promise<T>): Promise<T> {
  return retry();
  async function retry() {
    for (let attempt = 0; ; attempt++) {
      try { return await db.$transaction(run, { timeout: 25000 }); }
      catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2034" || attempt >= 2) throw error;
      }
    }
  }
}
type Event = { type: string; quantity: number; reason: string; actor: string | null; orderId?: string; reference?: string; remarks?: string };
export async function stockWrite(tx: Tx, productId: string, data: Prisma.ProductUpdateInput, event: Event) {
  await tx.$queryRaw`SELECT set_config('veyon.stock_event', ${JSON.stringify(event)}, true)`;
  const row = await tx.product.update({ where: { id: productId }, data });
  await tx.$queryRaw`SELECT set_config('veyon.stock_event', '', true)`;
  return row;
}
export type Adjustment = { type: "ADD" | "REMOVE" | "CORRECT" | "THRESHOLD"; quantity: number; reason: string; reference?: string; remarks?: string };
export function adjust(db: PrismaClient, productId: string, actor: string, input: Adjustment) {
  return transaction(db, async tx => {
    const p = await lockProduct(tx, productId);
    if (!p.trackStock) throw new ApiError(409, "STOCK_NOT_TRACKED", "Enable stock tracking before adjusting inventory.");
    const saved = balances(p);
    const available = input.type === "ADD" ? p.quantity + input.quantity :
      input.type === "REMOVE" ? p.quantity - input.quantity :
      input.type === "CORRECT" ? input.quantity - p.reserved - p.allocated : p.quantity;
    if (available < 0 || available + p.reserved + p.allocated > 1_000_000_000) {
      throw new ApiError(409, "INVALID_STOCK_BALANCE", "The adjustment must preserve existing reservations and allocations.");
    }
    return stockWrite(tx, productId, { quantity: available, updatedBy: { connect: { id: actor } },
      ...(input.type === "THRESHOLD" ? { lowStock: input.quantity } : {}) }, {
      ...input, actor, quantity: input.type === "THRESHOLD" ? input.quantity : Math.abs(saved.available - available),
      type: input.type === "ADD" ? "STOCK_IN" : input.type === "REMOVE" ? "STOCK_OUT" : "STOCK_ADJUSTMENT",
    });
  });
}
