import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { raw, Router, type Request, type Response } from "express";
import { z } from "zod";
import { Prisma, type PrismaClient, type ProductImage, type ProductDocument } from "../../generated/prisma/client";
import { getIdentity } from "../../middleware/auth";
import { logger } from "../../utils/logger";
import { ApiError, sendData } from "../../utils/response";
import { createImageStorage, imageMimeTypes, validateImage } from "../catalog/storage";
import { documentUpdate, imageOrder, imageUpdate, parse } from "./schemas";
import { lockProduct, productMissing, visibleProduct } from "./service";

const images = createImageStorage("SUPABASE_PRODUCT_IMAGES_BUCKET", "product-images");
const documents = createImageStorage("SUPABASE_PRODUCT_DOCUMENTS_BUCKET", "product-documents");
const limit = (key: string, fallback: number) => {
  const value = z.coerce.number().int().min(1024).max(50 * 1024 * 1024).safeParse(process.env[key] || fallback);
  if (!value.success) throw new Error(key + " must be a byte limit between 1024 and 52428800");
  return value.data;
};
export const productMediaOptions = {
  images: images.available, documents: documents.available,
  imageLimit: limit("PRODUCT_IMAGE_MAX_BYTES", 5 * 1024 * 1024),
  documentLimit: limit("PRODUCT_PDF_MAX_BYTES", 12 * 1024 * 1024),
};
const isImage = (req: Request) => imageMimeTypes.some(type => req.is(type));
const imageParser = raw({ type: [...imageMimeTypes], limit: productMediaOptions.imageLimit });
const pdfParser = raw({ type: "application/pdf", limit: productMediaOptions.documentLimit });
const invalid = (message: string) => new ApiError(400, "INVALID_MEDIA", message);

export function validatePdf(body: unknown, mime?: string) {
  if (mime !== "application/pdf" || !Buffer.isBuffer(body) || body.length > productMediaOptions.documentLimit ||
      !/^%PDF-\d\.\d/.test(body.toString("ascii", 0, 8)) ||
      !/%%EOF[\x00\t\n\f\r ]*$/.test(body.toString("latin1", Math.max(0, body.length - 1024)))) {
    throw new ApiError(415, "INVALID_PDF", "Choose a PDF with a valid header and end marker within the size limit");
  }
  return new Uint8Array(body);
}

export async function cleanupProductFiles(imagePaths: string[], documentPaths: string[], database?: PrismaClient) {
  if (database && imagePaths.length) {
    try {
      const retained = await database.orderItem.findMany({ where: {
        OR: imagePaths.map(path => ({ snapshot: { path: ["imagePaths"], array_contains: [path] } })),
      }, select: { snapshot: true } });
      const paths = new Set(retained.flatMap(row => (row.snapshot as { imagePaths?: string[] }).imagePaths ?? []));
      imagePaths = imagePaths.filter(path => !paths.has(path));
    } catch {
      logger.warn("Image cleanup deferred because order references could not be checked");
      imagePaths = [];
    }
  }
  await Promise.all(([["image", images, imagePaths], ["document", documents, documentPaths]] as const).map(async ([kind, storage, paths]) => {
    if (paths.length && !await storage.remove(paths)) logger.warn({ kind, paths }, "Product media cleanup failed");
  }));
}

export async function sendOrderImage(path: string, res: Response) {
  const type = path.endsWith(".png") ? "image/png" : path.endsWith(".webp") ? "image/webp" : "image/jpeg";
  if (!images.available) throw new ApiError(503, "STORAGE_UNAVAILABLE", "Product file storage is unavailable");
  const upstream = await images.read(path);
  if (upstream?.status === 404) throw mediaMissing();
  if (!upstream?.ok || !upstream.body) throw new ApiError(502, "FILE_UNAVAILABLE", "Could not read the product image");
  res.set({ "Cache-Control": "private, no-store", "Content-Type": type,
    "Cross-Origin-Resource-Policy": "cross-origin", "Content-Security-Policy": "sandbox" });
  await pipeline(Readable.from(upstream.body as unknown as AsyncIterable<Uint8Array>), res);
}

async function validateUpload(req: Request, productId: string, image: boolean) {
  const mime = req.get("Content-Type")?.split(";")[0].trim();
  const target = image
    ? validateImage(req.body, mime, productMediaOptions.imageLimit)
    : { ext: ".pdf", bytes: validatePdf(req.body, mime) };
  const path = "products/" + productId + (image ? "/images/" : "/documents/") + randomUUID() + target.ext;
  await (image ? images : documents).uploadBytes(path, target.bytes, mime!);
  return { path, size: target.bytes.length, mime: mime! };
}

async function touch(tx: Prisma.TransactionClient, productId: string, actor: string) {
  await tx.product.update({ where: { id: productId }, data: { updatedById: actor } });
}
const mediaMissing = () => new ApiError(404, "PRODUCT_MEDIA_NOT_FOUND", "Product file not found");
function forClient(item: ProductImage | ProductDocument) {
  return {
    id: item.id, productId: item.productId, position: item.position, size: item.size,
    ...("alt" in item ? { alt: item.alt, primary: item.primary, mime: item.mime } : { title: item.title, type: item.type }),
    url: "/admin/products/" + item.productId + "/assets/" + item.id,
  };
}

export async function sendAsset(db: PrismaClient, assetId: string, res: Response, options: { adminProduct?: string; download: boolean }) {
  const where = options.adminProduct ? { productId: options.adminProduct } : { product: visibleProduct };
  const image = await db.productImage.findFirst({ where: { id: assetId, ...where } });
  const doc = image ? null : await db.productDocument.findFirst({ where: { id: assetId, ...where } });
  if (!image && !doc) throw mediaMissing();
  const path = image?.path ?? doc!.path;
  const storage = image ? images : documents;
  if (!storage.available) throw new ApiError(503, "STORAGE_UNAVAILABLE", "Product file storage is unavailable");
  const upstream = await storage.read(path);
  if (upstream?.status === 404) throw mediaMissing();
  if (!upstream?.ok || !upstream.body) throw new ApiError(502, "FILE_UNAVAILABLE", "Could not read the product file");
  res.set({
    "Cache-Control": "private, no-store",
    "Content-Type": image?.mime ?? "application/pdf",
    "Content-Disposition": (options.download ? "attachment" : "inline") + '; filename="' + path.split("/").pop() + '"',
    "Cross-Origin-Resource-Policy": "cross-origin",
    "Content-Security-Policy": "sandbox",
  });
  await pipeline(Readable.from(upstream.body as unknown as AsyncIterable<Uint8Array>), res);
}

export function mediaRouter(database: () => PrismaClient) {
  const router = Router();
  router.get("/products/:id/assets/:assetId", async (req, res) => {
    await sendAsset(database(), parse(z.uuid(), req.params.assetId), res, { adminProduct: parse(z.uuid(), req.params.id), download: req.query.download === "1" });
  });

  router.patch("/products/:id/images/reorder", async (req, res) => {
    const productId = parse(z.uuid(), req.params.id);
    const { ids } = parse(imageOrder, req.body);
    const actor = getIdentity(res).user.id;
    await database().$transaction(async tx => {
      await lockProduct(tx, productId);
      const existing = await tx.productImage.findMany({ where: { productId }, select: { id: true } });
      if (ids.length !== existing.length || new Set(ids).size !== ids.length || existing.some(item => !ids.includes(item.id))) {
        throw invalid("Reorder must include each product image exactly once");
      }
      for (const [position, id] of ids.entries()) await tx.productImage.update({ where: { id }, data: { position } });
      await touch(tx, productId, actor);
    });
    sendData(req, res, { updated: true });
  });

  for (const kind of ["images", "documents"] as const) {
    const image = kind === "images";
    const path = "/products/:id/" + kind;
    const parser = image ? imageParser : pdfParser;
    router.post(path, parser, async (req, res) => {
      const d = database();
      const productId = parse(z.uuid(), req.params.id);
      if (!await d.product.count({ where: { id: productId } })) throw productMissing();
      const stored = await validateUpload(req, productId, image);
      let row;
      try {
        row = await d.$transaction(async tx => {
          await lockProduct(tx, productId);
          const actor = getIdentity(res).user.id;
          await touch(tx, productId, actor);
          if (image) {
            const result = await tx.productImage.aggregate({ where: { productId }, _count: true, _max: { position: true } });
            if (result._count >= 10) throw invalid("A product can have up to ten images");
            return tx.productImage.create({ data: { productId, ...stored, position: (result._max.position ?? -1) + 1, primary: result._count === 0 } });
          }
          const result = await tx.productDocument.aggregate({ where: { productId }, _count: true, _max: { position: true } });
          if (result._count >= 30) throw invalid("A product can have up to thirty documents");
          return tx.productDocument.create({ data: { productId, path: stored.path, size: stored.size, title: "Technical document", position: (result._max.position ?? -1) + 1 } });
        });
      } catch (error) {
        await cleanupProductFiles(image ? [stored.path] : [], image ? [] : [stored.path]);
        throw error;
      }
      res.status(201);
      sendData(req, res, forClient(row));
    });
    router.patch(path + "/:assetId", parser, async (req, res) => {
      const d = database();
      const productId = parse(z.uuid(), req.params.id);
      const id = parse(z.uuid(), req.params.assetId);
      const file = image ? isImage(req) : Boolean(req.is("application/pdf"));
      if (!req.is("application/json") && !file) throw invalid("Use JSON metadata or a supported replacement file");
      if (file && !(image ? await d.productImage.count({ where: { id, productId } }) : await d.productDocument.count({ where: { id, productId } }))) {
        throw mediaMissing();
      }
      const replacement = file ? await validateUpload(req, productId, image) : null;
      let previous: string | undefined;
      let row;
      try {
        row = await d.$transaction(async tx => {
          await lockProduct(tx, productId);
          await touch(tx, productId, getIdentity(res).user.id);
          if (image) {
            const old = await tx.productImage.findFirst({ where: { id, productId } });
            if (!old) throw mediaMissing();
            if (replacement) {
              previous = old.path;
              return tx.productImage.update({ where: { id }, data: replacement });
            }
            const { primary, alt } = parse(imageUpdate, req.body);
            if (primary) await tx.productImage.updateMany({ where: { productId, primary: true }, data: { primary: false } });
            if (primary === false && old.primary) throw invalid("Select another image as primary");
            return tx.productImage.update({ where: { id }, data: { primary, alt } });
          }
          const old = await tx.productDocument.findFirst({ where: { id, productId } });
          if (!old) throw mediaMissing();
          if (replacement) {
            previous = old.path;
            return tx.productDocument.update({ where: { id }, data: { path: replacement.path, size: replacement.size } });
          }
          return tx.productDocument.update({ where: { id }, data: parse(documentUpdate, req.body) });
        });
      } catch (error) {
        if (replacement) await cleanupProductFiles(image ? [replacement.path] : [], image ? [] : [replacement.path]);
        throw error;
      }
      if (previous) await cleanupProductFiles(image ? [previous] : [], image ? [] : [previous], database());
      sendData(req, res, forClient(row));
    });
    router.delete(path + "/:assetId", async (req, res) => {
      const d = database();
      const id = parse(z.uuid(), req.params.assetId);
      const productId = parse(z.uuid(), req.params.id);
      const path = await d.$transaction(async tx => {
        await lockProduct(tx, productId);
        await touch(tx, productId, getIdentity(res).user.id);
        if (image) {
          const row = await tx.productImage.findFirst({ where: { id, productId } });
          if (!row) throw mediaMissing();
          await tx.productImage.delete({ where: { id } });
          if (row.primary) {
            const next = await tx.productImage.findFirst({ where: { productId }, orderBy: { position: "asc" } });
            if (next) await tx.productImage.update({ where: { id: next.id }, data: { primary: true } });
          }
          return row.path;
        }
        const row = await tx.productDocument.findFirst({ where: { id, productId } });
        if (!row) throw mediaMissing();
        await tx.productDocument.delete({ where: { id } });
        return row.path;
      });
      await cleanupProductFiles(image ? [path] : [], image ? [] : [path], database());
      sendData(req, res, { deleted: true });
    });
  }
  return router;
}
