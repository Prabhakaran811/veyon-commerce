import { Prisma } from "../../generated/prisma/client";
import type { Product } from "../../generated/prisma/client";

const Decimal = Prisma.Decimal;
const two = (value: Prisma.Decimal) => value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
type PricingFields = Pick<Product, "mrp" | "sellingPrice" | "offerPrice" | "offerEnabled" | "offerStart" | "offerEnd" | "gstRate" | "priceIncludesGst" | "rfqOnly">;

export function priceProduct(product: PricingFields, now: Date) {
  const { mrp, sellingPrice, offerEnabled, offerPrice, offerStart, offerEnd, gstRate, priceIncludesGst, rfqOnly } = product;
  if (rfqOnly || !sellingPrice) return null;
  const onOffer = Boolean(offerEnabled && offerPrice && offerStart && offerEnd && offerStart <= now && now < offerEnd);
  const effective = onOffer ? offerPrice! : sellingPrice;
  const factor = gstRate.div(100).plus(1);
  const gross = two(priceIncludesGst ? effective : effective.mul(factor));
  const grossMrp = mrp ? two(priceIncludesGst ? mrp : mrp.mul(factor)) : null;
  const savings = grossMrp ? Decimal.max(0, grossMrp.minus(gross)) : new Decimal(0);
  const discount = grossMrp?.gt(0) ? savings.mul(100).div(grossMrp).floor().toNumber() : 0;
  const gst = two(priceIncludesGst ? gross.minus(gross.div(factor)) : gross.minus(effective));
  return {
    effective: effective.toFixed(2), final: gross.toFixed(2), mrp: grossMrp?.toFixed(2) ?? null,
    savings: savings.toFixed(2), discount, gst: gst.toFixed(2), gstRate: gstRate.toFixed(2), onOffer,
    priceIncludesGst, offerEnd: onOffer ? offerEnd?.toISOString() : undefined,
  };
}

export function stockStatus(product: Pick<Product, "trackStock" | "availability" | "quantity" | "lowStock" | "minOrder" | "allowBackorder">) {
  if (!product.trackStock) return product.availability;
  if (product.quantity < product.minOrder) return product.allowBackorder ? "BACKORDER" : "OUT_OF_STOCK";
  return product.quantity <= product.lowStock ? "LIMITED_STOCK" : "IN_STOCK";
}

export const offerSql = (now: Date) => Prisma.sql`(NOT p."rfqOnly" AND p."offerEnabled" AND p."offerPrice" IS NOT NULL
  AND p."offerStart" <= ${now} AND ${now} < p."offerEnd") IS TRUE`;
export const grossSql = (amount: Prisma.Sql) => Prisma.sql`round((${amount}) * CASE WHEN p."priceIncludesGst" THEN 1 ELSE 1 + p."gstRate" / 100 END, 2)`;
export const stockSql = Prisma.sql`CASE WHEN NOT p."trackStock" THEN p.availability::text
  WHEN p.quantity < p."minOrder" THEN CASE WHEN p."allowBackorder" THEN 'BACKORDER' ELSE 'OUT_OF_STOCK' END
  WHEN p.quantity <= p."lowStock" THEN 'LIMITED_STOCK' ELSE 'IN_STOCK' END`;
