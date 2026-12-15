import { z } from "zod";
import { ApiError } from "../../utils/response";
import { maxItems, maxQuantity } from "./limits";

export { maxItems, maxQuantity } from "./limits";
export const list = z.enum(["CART", "SAVED", "WISHLIST"]);
export const quantity = z.number().int().min(1).max(maxQuantity);
export const ids = z.array(z.uuid()).min(1).max(maxItems);
const entry = z.object({
  productId: z.uuid(), list, quantity, selected: z.boolean(), addedAt: z.iso.datetime(),
  lastPrice: z.string().regex(/^\d{1,14}\.\d{2}$/).nullable().default(null),
}).strict();
export const entries = z.array(entry).max(3 * maxItems).superRefine((rows, ctx) => {
  const seen = new Set<string>();
  for (const [index, row] of rows.entries()) {
    const key = row.list + row.productId;
    if (seen.has(key) || rows.filter(other => other.list === row.list).length > maxItems) {
      ctx.addIssue({ code: "custom", path: [index], message: "Duplicate entry or list limit exceeded" });
      return;
    }
    seen.add(key);
  }
});
export const action = z.discriminatedUnion("type", [
  z.object({ type: z.literal("add"), productId: z.uuid(), list: z.enum(["CART", "WISHLIST"]), quantity: quantity.optional() }).strict(),
  z.object({ type: z.literal("quantity"), productId: z.uuid(), quantity }).strict(),
  z.object({ type: z.literal("select"), productIds: ids, selected: z.boolean() }).strict(),
  z.object({ type: z.literal("remove"), productIds: ids, list }).strict(),
  z.object({ type: z.literal("transfer"), productIds: ids, from: list, to: list, keep: z.boolean().default(false) }).strict(),
  z.object({ type: z.literal("acknowledge"), productId: z.uuid() }).strict(),
]);
export const merge = z.object({ token: z.uuid(), entries, expectedAccount: z.uuid().optional() }).strict();
export type Entry = z.infer<typeof entry>;
export type Action = z.infer<typeof action>;
export function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new ApiError(400, "INVALID_SHOPPING_INPUT", result.error.issues[0]?.message ?? "Invalid shopping request");
  return result.data;
}
