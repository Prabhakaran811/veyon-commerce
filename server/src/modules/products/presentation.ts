import { createHash } from "node:crypto";
import { priceProduct, stockStatus } from "./pricing";
import type { CardProduct, FullProduct } from "./service";

const version = (path: string) => "?v=" + createHash("sha256").update(path).digest("hex").slice(0, 16);
const publicAsset = (id: string, path: string) => "/products/assets/" + id + version(path);
const adminAsset = (productId: string, id: string, path: string) => "/admin/products/" + productId + "/assets/" + id + version(path);

export function publicCard(product: CardProduct, now: Date) {
  return {
    id: product.id, slug: product.slug, name: product.name, sku: product.sku, mpn: product.mpn,
    model: product.model, series: product.series, shortDescription: product.shortDescription, brand: product.brand,
    subcategory: product.subcategory, condition: product.condition,
    images: product.images.map(image => ({ id: image.id, alt: image.alt, url: publicAsset(image.id, image.path) })),
    specifications: product.specifications.map(item => ({ id: item.id, group: item.group, name: item.name, value: item.value, unit: item.unit })),
    price: priceProduct(product, now), rfqOnly: product.rfqOnly, availability: stockStatus(product),
    dispatch: product.dispatch, minOrder: product.minOrder, unit: product.unit,
    featured: product.featured, newArrival: product.newArrival, bestSeller: product.bestSeller,
  };
}

export function publicDetail(product: FullProduct, now: Date) {
  return {
    ...publicCard(product, now), description: product.description, country: product.country, hsn: product.hsn,
    metaTitle: product.metaTitle, metaDescription: product.metaDescription,
    weight: product.weight?.toString() ?? null, packageWeight: product.packageWeight?.toString() ?? null, weightUnit: product.weightUnit,
    length: product.length?.toString() ?? null, width: product.width?.toString() ?? null, height: product.height?.toString() ?? null,
    dimensionUnit: product.dimensionUnit, packageContents: product.packageContents,
    warrantyDuration: product.warrantyDuration, warrantyType: product.warrantyType, warrantyDescription: product.warrantyDescription,
    returnEligible: product.returnEligible, returnPolicy: product.returnPolicy,
    maxOrder: product.maxOrder, increment: product.increment,
    documents: product.documents.map(doc => ({ id: doc.id, title: doc.title, type: doc.type, size: doc.size, url: publicAsset(doc.id, doc.path) })),
  };
}

export function adminProduct(product: CardProduct | FullProduct, now: Date) {
  return {
    ...product, price: priceProduct(product, now), stockStatus: stockStatus(product),
    images: product.images.map(image => ({ id: image.id, alt: image.alt, size: image.size, mime: image.mime,
      position: image.position, primary: image.primary, url: adminAsset(product.id, image.id, image.path) })),
    ...("documents" in product ? { documents: product.documents.map(doc => ({
      id: doc.id, title: doc.title, type: doc.type, size: doc.size, position: doc.position,
      url: adminAsset(product.id, doc.id, doc.path),
    })) } : {}),
  };
}
