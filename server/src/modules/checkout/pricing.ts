import { Prisma } from "../../generated/prisma/client";
import { priceProduct } from "../products/pricing";
import type { CardProduct } from "../products/service";
import type { Settings } from "./validation";

export const amount = (value: string | number | Prisma.Decimal = 0) => new Prisma.Decimal(value);
const round = (value: Prisma.Decimal) => value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
type TaxKind = "CGST" | "SGST" | "UTGST" | "IGST";
type Taxes = { kind: TaxKind; rate: string; value: Prisma.Decimal }[];
type Location = { stateCode: string; pinCode: string };
const unionTax = new Set(["04", "26", "31", "35", "38"]);

export function taxTreatment(settings: Settings, shipping?: string, billing?: string, pickup = false) {
  const seller = settings.seller;
  if (!seller) return { problem: "Seller commerce information has not been configured." };
  const origin = seller.dispatchAddress.stateCode;
  if (seller.registeredAddress.stateCode !== origin) {
    return { problem: "The configured seller and dispatch states differ. Tax treatment requires manual review." };
  }
  if (!shipping || !billing) return { problem: "Select a delivery address and billing information." };
  if (shipping !== billing) return { problem: "Different billing and delivery states require manual tax review." };
  const destination = pickup ? origin : shipping;
  if (pickup && shipping !== origin) return { problem: "Interstate customer pickup requires manual tax review." };
  if (!seller.gstRegistered) return { kinds: [] as TaxKind[], origin, destination };
  const kinds: TaxKind[] = origin === destination
    ? ["CGST", unionTax.has(origin) ? "UTGST" : "SGST"]
    : ["IGST"];
  return { kinds, origin, destination };
}

export function calculateTax(value: Prisma.Decimal, rate: Prisma.Decimal, included: boolean, kinds: TaxKind[]) {
  const taxable = round(included ? value.div(rate.div(100).plus(1)) : value);
  const gst = included ? round(value.minus(taxable)) : round(taxable.mul(rate).div(100));
  const taxes: Taxes = kinds.map((kind, index) => {
    const first = kinds.length === 2 ? round(gst.div(2)) : gst;
    return { kind, rate: rate.div(kinds.length).toFixed(2), value: index === 0 ? first : gst.minus(first) };
  });
  return { taxable, gst, total: taxable.plus(gst), taxes: rate.isZero() ? [] : taxes };
}

const compare = (a: { priority: number; id: string }, b: { priority: number; id: string }) => a.priority - b.priority || a.id.localeCompare(b.id);
export const within = (value: Prisma.Decimal, rule: { minimum: string; maximum: string | null }) =>
  value.gte(rule.minimum) && (rule.maximum === null || value.lte(rule.maximum));

export function shippingOptions(settings: Settings, location: Location, subtotal: Prisma.Decimal) {
  const zone = settings.zones.filter(rule => rule.active).map(rule => ({
    rule, specificity: rule.pins.includes(location.pinCode) ? 3 :
      rule.ranges.some(range => range.from <= location.pinCode && location.pinCode <= range.to) ? 2 :
        rule.states.includes(location.stateCode) ? 1 : 0,
  })).filter(match => match.specificity > 0)
    .sort((a, b) => b.specificity - a.specificity || compare(a.rule, b.rule))[0]?.rule;
  if (!zone) return [];
  return settings.methods.filter(method => method.active && method.zoneId === zone.id && within(subtotal, method) &&
    (!method.pickup || settings.seller?.dispatchAddress.stateCode === location.stateCode))
    .sort(compare).map(method => ({
      id: method.id, name: method.name, description: method.description, dispatch: method.dispatch,
      delivery: method.delivery, pickup: method.pickup, charge: amount(method.freeAt !== null && subtotal.gte(method.freeAt) ? "0" : method.charge).toFixed(2),
    }));
}

export function quoteProducts(rows: { product: CardProduct; quantity: number }[], now: Date) {
  return rows.flatMap(({ product, quantity }) => {
    const price = priceProduct(product, now);
    const regular = priceProduct({ ...product, offerEnabled: false }, now);
    if (!price || !regular) return [];
    const basis = { rate: product.gstRate, included: product.priceIncludesGst };
    const current = calculateTax(amount(price.effective).mul(quantity), basis.rate, basis.included, []);
    const regularLine = calculateTax(amount(regular.effective).mul(quantity), basis.rate, basis.included, []);
    const mrp = calculateTax((product.mrp ?? amount(regular.effective)).mul(quantity), basis.rate, basis.included, []);
    return [{
      id: product.id, quantity, unit: price.final, regularUnit: regular.final, price, basis, current,
      regular: regularLine.taxable, mrp: mrp.taxable,
    }];
  });
}

export function totals(lines: ReturnType<typeof quoteProducts>, shippingCharge: string, rate: string, kinds: TaxKind[]) {
  let taxable = amount(), regular = amount(), mrp = amount(), productTax = amount(), quantity = 0;
  const components = new Map<string, { kind: TaxKind; rate: string; value: Prisma.Decimal }>();
  for (const line of lines) {
    const tax = calculateTax(amount(line.price.effective).mul(line.quantity), line.basis.rate, line.basis.included, kinds);
    taxable = taxable.plus(tax.taxable);
    productTax = productTax.plus(tax.gst);
    regular = regular.plus(line.regular);
    mrp = mrp.plus(line.mrp);
    quantity += line.quantity;
    for (const component of tax.taxes) {
      const key = component.kind + ":" + component.rate;
      const existing = components.get(key);
      components.set(key, { ...component, value: (existing?.value ?? amount()).plus(component.value) });
    }
  }
  const delivery = calculateTax(amount(shippingCharge), amount(rate), false, kinds);
  return {
    quantity, distinct: lines.length, taxable: taxable.toFixed(2), mrp: mrp.toFixed(2), regular: regular.toFixed(2),
    productDiscount: mrp.minus(regular).toFixed(2), offerSavings: regular.minus(taxable).toFixed(2),
    savings: mrp.minus(taxable).toFixed(2),
    taxes: [...components.values()].map(row => ({ ...row, value: row.value.toFixed(2) })),
    shippingTaxBreakdown: delivery.taxes.map(row => ({ ...row, value: row.value.toFixed(2) })),
    productTax: productTax.toFixed(2), shipping: delivery.taxable.toFixed(2), shippingTax: delivery.gst.toFixed(2),
    totalTax: productTax.plus(delivery.gst).toFixed(2),
    payable: taxable.plus(productTax).plus(delivery.total).toFixed(2),
  };
}
