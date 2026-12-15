import { Router, raw, type Response } from "express";
import { z } from "zod";
import type { PrismaClient } from "../../generated/prisma/client";
import { getIdentity, requireCsrf } from "../../middleware/auth";
import { ApiError, sendData } from "../../utils/response";
import { categoryFields, listFields, publicList, slug, statusFields, subcategoryFields, subcategoryList } from "./schemas";
import { imageUrl, maxImageBytes, storageAvailable, uploadImage } from "./storage";
import { visibleProduct } from "../products/service";

const orders = {
  order: [{ displayOrder: "asc" }, { name: "asc" }, { id: "asc" }],
  name: [{ name: "asc" }, { id: "asc" }],
  newest: [{ createdAt: "desc" }, { id: "asc" }],
} as const;
const missing = () => new ApiError(404, "CATEGORY_NOT_FOUND", "Category or subcategory not found");

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new ApiError(400, "INVALID_REQUEST", (issue.path.join(".") || "Request") + " — " + issue.message);
  }
  return result.data;
}

function resource<T extends { imagePath: string | null }>(record: T) {
  return { ...record, imageUrl: imageUrl(record.imagePath) };
}

const productCounts = { select: { products: { where: visibleProduct } } };
function publicSub<T extends { imagePath: string | null; _count?: { products: number } }>(record: T) {
  const { _count, ...item } = record;
  return { ...resource(item), productCount: _count?.products ?? 0 };
}

function orderArgs(query: z.infer<typeof listFields> | z.infer<typeof publicList>) {
  return { skip: (query.page - 1) * query.limit, take: query.limit, orderBy: [...orders[query.sort]] };
}

function textFilter(search: string) {
  return search ? { OR: [
    { name: { contains: search, mode: "insensitive" as const } },
    { slug: { contains: search, mode: "insensitive" as const } },
  ] } : {};
}

function statusFilter(status?: "active" | "inactive") {
  return status ? { active: status === "active" } : {};
}

function page<T>(items: T[], total: number, query: { page: number; limit: number }) {
  return { items, total, page: query.page, limit: query.limit };
}

function requireDatabase(db?: PrismaClient) {
  if (!db) throw new ApiError(503, "CATALOG_UNAVAILABLE", "The catalogue database is unavailable");
  return db;
}

function mutationError(error: unknown, action: string): never {
  const code = typeof error === "object" && error && "code" in error ? error.code : undefined;
  if (code === "P2002") throw new ApiError(409, "SLUG_EXISTS", "This slug is already in use");
  if (code === "P2025") throw missing();
  if (code === "P2003") {
    if (action === "delete") throw new ApiError(409, "CATEGORY_IN_USE", "Remove or reassign dependent records before deleting");
    throw new ApiError(409, "INVALID_PARENT", "Select an existing parent category");
  }
  throw error;
}

function actor(res: Response) {
  return getIdentity(res).user.id;
}

export function catalogAdminRouter(db?: PrismaClient) {
  const database = () => requireDatabase(db);
  const router = Router();
  router.use((req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "GET" && req.method !== "HEAD") return requireCsrf(req, res, next);
    next();
  });
  router.get("/catalog/options", (req, res) => sendData(req, res, { images: storageAvailable }));
  router.get("/catalog/parents", async (req, res) => {
    sendData(req, res, await database().category.findMany({
      select: { id: true, name: true }, orderBy: [...orders.name],
    }));
  });
  router.post("/catalog/images", raw({ type: ["image/png", "image/jpeg", "image/webp"], limit: maxImageBytes }), async (req, res) => {
    const result = await uploadImage(req.body, req.get("Content-Type"));
    req.log.info({ actorId: actor(res), action: "catalog.image.upload" }, "Catalog image uploaded");
    res.status(201);
    sendData(req, res, result);
  });
  router.get("/catalog/summary", async (req, res) => {
    const d = database();
    const [categories, subcategories, active] = await d.$transaction([
      d.category.count(), d.subcategory.count(), d.category.count({ where: { active: true } }),
    ]);
    sendData(req, res, { categories, subcategories, active });
  });
  router.get("/categories", async (req, res) => {
    const q = parse(listFields, req.query);
    const where = { ...textFilter(q.search), ...statusFilter(q.status) };
    const d = database();
    const [items, total] = await d.$transaction([
      d.category.findMany({ ...orderArgs(q), where, include: { _count: { select: { subcategories: true } } } }),
      d.category.count({ where }),
    ]);
    sendData(req, res, page(items.map(resource), total, q));
  });
  router.get("/categories/:id", async (req, res) => {
    const category = await database().category.findUnique({
      where: { id: parse(z.uuid(), req.params.id) }, include: { _count: { select: { subcategories: true } } },
    });
    if (!category) throw missing();
    sendData(req, res, resource(category));
  });
  router.get("/subcategories", async (req, res) => {
    const q = parse(subcategoryList, req.query);
    const where = { categoryId: q.categoryId, ...textFilter(q.search), ...statusFilter(q.status) };
    const d = database();
    const [items, total] = await d.$transaction([
      d.subcategory.findMany({ ...orderArgs(q), where, include: { category: { select: { id: true, name: true } }, _count: productCounts } }),
      d.subcategory.count({ where }),
    ]);
    sendData(req, res, page(items.map(publicSub), total, q));
  });
  router.get("/subcategories/:id", async (req, res) => {
    const item = await database().subcategory.findUnique({
      where: { id: parse(z.uuid(), req.params.id) }, include: { category: { select: { id: true, name: true } }, _count: productCounts },
    });
    if (!item) throw missing();
    sendData(req, res, publicSub(item));
  });

  for (const kind of ["categories", "subcategories"] as const) {
    const path = "/" + kind;
    const main = kind === "categories";
    router.post(path, async (req, res) => {
      const d = database();
      const record = main
        ? await d.category.create({ data: parse(categoryFields, req.body) }).catch(error => mutationError(error, "create"))
        : await d.subcategory.create({ data: parse(subcategoryFields, req.body) }).catch(error => mutationError(error, "create"));
      req.log.info({ actorId: actor(res), action: kind + ".create", id: record.id }, "Catalog updated");
      res.status(201);
      sendData(req, res, resource(record));
    });
    router.patch(path + "/:id", async (req, res) => {
      const d = database();
      const where = { id: parse(z.uuid(), req.params.id) };
      const record = main
        ? await d.category.update({ where, data: parse(categoryFields.partial(), req.body) }).catch(error => mutationError(error, "update"))
        : await d.subcategory.update({ where, data: parse(subcategoryFields.partial(), req.body) }).catch(error => mutationError(error, "update"));
      req.log.info({ actorId: actor(res), action: kind + ".edit", id: record.id }, "Catalog updated");
      sendData(req, res, resource(record));
    });
    router.patch(path + "/:id/status", async (req, res) => {
      const d = database();
      const where = { id: parse(z.uuid(), req.params.id) };
      const data = parse(statusFields, req.body);
      const record = await (main ? d.category.update({ where, data }) : d.subcategory.update({ where, data }))
        .catch(error => mutationError(error, "status"));
      req.log.info({ actorId: actor(res), action: kind + ".status", id: record.id, active: data.active }, "Catalog updated");
      sendData(req, res, resource(record));
    });
    router.delete(path + "/:id", async (req, res) => {
      const d = database();
      const where = { id: parse(z.uuid(), req.params.id) };
      await (main ? d.category.delete({ where }) : d.subcategory.delete({ where })).catch(error => mutationError(error, "delete"));
      req.log.info({ actorId: actor(res), action: kind + ".delete", id: where.id }, "Catalog updated");
      sendData(req, res, { deleted: true });
    });
  }
  return router;
}

export function catalogPublicRouter(db?: PrismaClient) {
  const database = () => requireDatabase(db);
  const router = Router();
  const children = { where: { active: true }, orderBy: [...orders.order], include: { _count: productCounts } };
  router.use("/categories", (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  router.get("/categories", async (req, res) => {
    const q = parse(publicList, req.query);
    const where = { active: true, ...textFilter(q.search) };
    const d = database();
    const [items, total] = await d.$transaction([
      d.category.findMany({ where, ...orderArgs(q), include: { subcategories: children } }), d.category.count({ where }),
    ]);
    sendData(req, res, page(items.map(item => ({
      ...resource(item), productCount: item.subcategories.reduce((sum, child) => sum + child._count.products, 0),
      subcategories: item.subcategories.map(publicSub),
    })), total, q));
  });
  router.get("/categories/:slug", async (req, res) => {
    const record = await database().category.findFirst({
      where: { slug: parse(slug, req.params.slug), active: true },
      include: { subcategories: children },
    });
    if (!record) throw missing();
    sendData(req, res, { ...resource(record), productCount: record.subcategories.reduce((sum, child) => sum + child._count.products, 0),
      subcategories: record.subcategories.map(publicSub) });
  });
  router.get("/categories/:slug/subcategories", async (req, res) => {
    const q = parse(publicList, req.query);
    const d = database();
    const parent = await d.category.findFirst({ where: { slug: parse(slug, req.params.slug), active: true }, select: { id: true } });
    if (!parent) throw missing();
    const where = { categoryId: parent.id, active: true, category: { active: true }, ...textFilter(q.search) };
    const [items, total] = await d.$transaction([
      d.subcategory.findMany({ where, ...orderArgs(q), include: { _count: productCounts } }), d.subcategory.count({ where }),
    ]);
    sendData(req, res, page(items.map(publicSub), total, q));
  });
  return router;
}
