import { z } from "zod";
import { cardSchema } from "@/features/products/model";

export type List = "CART" | "SAVED" | "WISHLIST";
export type Action =
  | { type: "add"; productId: string; list: "CART" | "WISHLIST"; quantity?: number }
  | { type: "quantity"; productId: string; quantity: number }
  | { type: "select"; productIds: string[]; selected: boolean }
  | { type: "remove"; productIds: string[]; list: List }
  | { type: "transfer"; productIds: string[]; from: List; to: List; keep?: boolean }
  | { type: "acknowledge"; productId: string };

export const entrySchema = z.object({
  productId: z.uuid(), list: z.enum(["CART", "SAVED", "WISHLIST"]), quantity: z.number(),
  selected: z.boolean(), addedAt: z.string(), lastPrice: z.string().nullable(),
});
export const itemSchema = entrySchema.extend({
  product: cardSchema.nullable(), problem: z.string().nullable(), maximum: z.number(), increment: z.number(),
  subtotal: z.string().nullable(), priceChanged: z.boolean(),
});
const money = z.string();
const summary = z.object({
  totalMrp: money, regularSubtotal: money, productDiscount: money, offerSavings: money, savings: money,
  subtotal: money, total: money, gst: money, itemQuantity: z.number(), distinctProducts: z.number(),
  gstBreakdown: z.array(z.object({ rate: z.string(), amount: money })),
});
export const stateSchema = z.object({
  items: z.array(itemSchema), notices: z.array(z.string()), cartCount: z.number(), wishlistCount: z.number(), summary,
});
export type Entry = z.infer<typeof entrySchema>;
export type ShoppingItem = z.infer<typeof itemSchema>;
export type Summary = z.infer<typeof summary>;
export type ShoppingState = z.infer<typeof stateSchema>;
