import { Router, raw } from "express";
import { z } from "zod";
import type { Brand, Prisma, PrismaClient } from "../../generated/prisma/client";
import { getIdentity, requireCsrf } from "../../middleware/auth";
import { logger } from "../../utils/logger";
import { ApiError, sendData } from "../../utils/response";
import { statusFields } from "../catalog/schemas";
import { createImageStorage, imageMimeTypes, maxImageBytes } from "../catalog/storage";
import { brandFields, brandList, brandSlug, brandSlugFromName, nameKey, publicBrandList } from "./schemas";
import { visibleProduct } from "../products/service";

const images = createImageStorage("SUPABASE_BRAND_BUCKET", "brand-images");
const imageKind = z.enum(["logo", "banner"]);
const missing = () => new ApiError(404, "BRAND_NOT_FOUND", "Brand not found");
const conflict = () => new ApiError(409, "BRAND_CHANGED", "The brand changed. Refresh and try again.");

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new ApiError(400, "INVALID_REQUEST", (issue.path.join(".") || "Request") + " — " + issue.message);
  }
  return result.data;
}

function requireDatabase(db?: PrismaClient) {
  if (!db) throw new ApiError(503, "CATALOG_UNAVAILABLE", "The catalogue database is unavailable");
  return db;
}

const counts = { select: { products: { where: visibleProduct } } };
function present(brand: Brand & { _count?: { products: number } }, admin = false) {
  const { logoPath, bannerPath, nameKey: normalizedName, _count, ...data } = brand;
  return {
    ...data, ...(admin ? { logoPath, bannerPath } : {}),
    logoUrl: images.url(logoPath), bannerUrl: images.url(bannerPath), productCount: _count?.products ?? 0,
    initial: /^[a-z]/.test(normalizedName) ? normalizedName[0].toUpperCase() : null,
  };
}

function mutationError(error: unknown): never {
  const code = typeof error === "object" && error && "code" in error ? error.code : undefined;
  if (code === "P2002") throw new ApiError(409, "BRAND_EXISTS", "A brand with this name or slug already exists");
  if (code === "P2025") throw missing();
  if (code === "P2003") throw new ApiError(409, "BRAND_IN_USE", "Deactivate this brand while it has dependent records");
  throw error;
}

const orders = {
  order: [{ displayOrder: "asc" }, { nameKey: "asc" }],
  name: [{ nameKey: "asc" }],
  "name-desc": [{ nameKey: "desc" }],
  newest: [{ createdAt: "desc" }, { nameKey: "asc" }],
} satisfies Record<string, Prisma.BrandOrderByWithRelationInput[]>;

async function list(db: PrismaClient, q: z.infer<typeof brandList>, admin: boolean) {
  const where: Prisma.BrandWhereInput = {
    active: admin ? (q.status ? q.status === "active" : undefined) : true,
    featured: q.featured,
    nameKey: q.letter ? { startsWith: q.letter.toLowerCase() } : undefined,
    OR: q.search ? [{ nameKey: { contains: nameKey(q.search) } }, { slug: { contains: q.search.toLowerCase() } }] : undefined,
  };
  const [items, total] = await db.$transaction([
    db.brand.findMany({ where, orderBy: orders[q.sort], skip: (q.page - 1) * q.limit, take: q.limit, include: { _count: counts } }),
    db.brand.count({ where }),
  ], { isolationLevel: "RepeatableRead" });
  return { items: items.map(item => present(item, admin)), total, page: q.page, limit: q.limit };
}

async function cleanup(...paths: (string | null)[]) {
  const keys = paths.filter((path): path is string => Boolean(path));
  if (keys.length && !await images.remove(keys)) logger.warn({ paths: keys }, "Brand storage cleanup failed");
}

export function brandsAdminRouter(db?: PrismaClient) {
  const router = Router();
  router.use("/brands", (req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    if (!["GET", "HEAD"].includes(req.method)) return requireCsrf(req, res, next);
    next();
  });
  router.get("/brands", async (req, res) => sendData(req, res, await list(requireDatabase(db), parse(brandList, req.query), true)));
  router.get("/brands/summary", async (req, res) => {
    const { brand } = requireDatabase(db);
    const [total, active, featured] = await requireDatabase(db).$transaction([
      brand.count(), brand.count({ where: { active: true } }), brand.count({ where: { featured: true } }),
    ], { isolationLevel: "RepeatableRead" });
    sendData(req, res, { total, active, inactive: total - active, featured, images: images.available });
  });
  router.get("/brands/:id", async (req, res) => {
    const record = await requireDatabase(db).brand.findUnique({ where: { id: parse(z.uuid(), req.params.id) }, include: { _count: counts } });
    if (!record) throw missing();
    sendData(req, res, present(record, true));
  });
  router.post("/brands", async (req, res) => {
    const { name, slug, ...fields } = parse(brandFields, req.body);
    const record = await requireDatabase(db).brand.create({
      data: { ...fields, name, nameKey: nameKey(name), slug: slug ?? parse(brandSlug, brandSlugFromName(name)) },
    }).catch(mutationError);
    req.log.info({ actorId: getIdentity(res).user.id, brandId: record.id, action: "brand.create" });
    res.status(201);
    sendData(req, res, present(record, true));
  });
  router.patch("/brands/:id", async (req, res) => {
    const data = parse(brandFields.partial(), req.body);
    const record = await requireDatabase(db).brand.update({
      where: { id: parse(z.uuid(), req.params.id) }, data: { ...data, nameKey: data.name ? nameKey(data.name) : undefined },
    }).catch(mutationError);
    req.log.info({ actorId: getIdentity(res).user.id, brandId: record.id, action: "brand.edit" });
    sendData(req, res, present(record, true));
  });
  router.patch("/brands/:id/status", async (req, res) => {
    const record = await requireDatabase(db).brand.update({
      where: { id: parse(z.uuid(), req.params.id) }, data: parse(statusFields, req.body),
    }).catch(mutationError);
    req.log.info({ actorId: getIdentity(res).user.id, brandId: record.id, action: "brand.status", active: record.active });
    sendData(req, res, present(record, true));
  });
  router.delete("/brands/:id", async (req, res) => {
    const deleted = await requireDatabase(db).brand.delete({ where: { id: parse(z.uuid(), req.params.id) } }).catch(mutationError);
    await cleanup(deleted.logoPath, deleted.bannerPath);
    req.log.info({ actorId: getIdentity(res).user.id, brandId: deleted.id, action: "brand.delete" });
    sendData(req, res, { deleted: true });
  });

  for (const method of ["post", "delete"] as const) {
    router[method]("/brands/:id/images/:kind", raw({ type: [...imageMimeTypes], limit: maxImageBytes }), async (req, res) => {
      const d = requireDatabase(db);
      const id = parse(z.uuid(), req.params.id);
      const kind = parse(imageKind, req.params.kind);
      const field = kind === "logo" ? "logoPath" : "bannerPath";
      const previous = await d.brand.findUnique({ where: { id } });
      if (!previous) throw missing();
      const newPath = method === "post"
        ? (await images.upload(req.body, req.get("Content-Type"), "brands/" + (kind === "logo" ? "logos" : "banners"))).imagePath
        : null;
      let saved: Brand;
      try {
        saved = await d.brand.update({ where: { id, [field]: previous[field] }, data: { [field]: newPath } });
      } catch (error) {
        await cleanup(newPath);
        if (typeof error === "object" && error && "code" in error && error.code === "P2025") throw conflict();
        throw error;
      }
      await cleanup(previous[field]);
      req.log.info({ actorId: getIdentity(res).user.id, brandId: id, kind, action: "brand.image." + method });
      sendData(req, res, present(saved, true));
    });
  }
  return router;
}

export function brandsPublicRouter(db?: PrismaClient) {
  const router = Router();
  router.use("/brands", (_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
  router.get("/brands", async (req, res) => sendData(req, res, await list(requireDatabase(db), parse(publicBrandList, req.query), false)));
  router.get("/brands/featured", async (req, res) => {
    const query = parse(publicBrandList, req.query);
    sendData(req, res, await list(requireDatabase(db), { ...query, featured: true, sort: "order" }, false));
  });
  router.get("/brands/:slug", async (req, res) => {
    const slug = brandSlug.safeParse(req.params.slug);
    if (!slug.success) throw missing();
    const brand = await requireDatabase(db).brand.findUnique({ where: { slug: slug.data, active: true }, include: { _count: counts } });
    if (!brand) throw missing();
    sendData(req, res, present(brand));
  });
  return router;
}
