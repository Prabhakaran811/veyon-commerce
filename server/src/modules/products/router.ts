import { Router, type RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { Prisma, type PrismaClient } from "../../generated/prisma/client";
import { getIdentity, requireCsrf } from "../../middleware/auth";
import { ApiError, sendData, sendError } from "../../utils/response";
import { adminQuery, bulkStatus, changeStatus, changeStock, parse, productFields, productQuery, templateInput } from "./schemas";
import { bulkProducts, cardProduct, duplicateProduct, fullProduct, lockProduct, productMissing, saveProduct, templateData, translateProductError, validateBusiness, visibleProduct, type ProductInput } from "./service";
import { productFilters, productPage, productSummary } from "./query";
import { adminProduct, publicCard, publicDetail } from "./presentation";
import { cleanupProductFiles, mediaRouter, productMediaOptions, sendAsset } from "./media";
import { priceProduct } from "./pricing";

function database(db?: PrismaClient) {
  if (!db) throw new ApiError(503, "CATALOG_UNAVAILABLE", "The catalogue database is unavailable");
  return db;
}
const noStore: RequestHandler = (_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); };
const productSlug = z.string().max(120).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const id = (value: unknown) => parse(z.uuid(), value);

export function productsAdminRouter(db?: PrismaClient) {
  const router = Router();
  const get = () => database(db);
  router.use(["/products", "/specification-templates"], noStore, (req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return requireCsrf(req, res, next);
    next();
  });
  router.use(mediaRouter(get));
  router.get("/products/options", async (req, res) => {
    const d = get();
    const [categories, brands] = await d.$transaction([
      d.category.findMany({
        orderBy: [{ displayOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, slug: true, active: true,
          subcategories: { orderBy: [{ displayOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, slug: true, active: true } } },
      }),
      d.brand.findMany({ orderBy: { nameKey: "asc" }, select: { id: true, name: true, slug: true, active: true } }),
    ]);
    sendData(req, res, { ...productMediaOptions, categories, brands });
  });
  router.get("/products/summary", async (req, res) => sendData(req, res, await productSummary(get(), new Date())));
  router.post("/products/price-preview", (req, res) => {
    const value = parse(productFields.pick({
      mrp: true, sellingPrice: true, offerPrice: true, offerEnabled: true, offerStart: true, offerEnd: true,
      priceIncludesGst: true, gstRate: true, rfqOnly: true,
    }), req.body);
    const decimal = (value?: string | null) => value == null ? null : new Prisma.Decimal(value);
    const preview = {
      mrp: decimal(value.mrp), sellingPrice: decimal(value.sellingPrice), offerPrice: decimal(value.offerPrice),
      offerEnabled: value.offerEnabled ?? false, offerStart: value.offerStart ? new Date(value.offerStart) : null,
      offerEnd: value.offerEnd ? new Date(value.offerEnd) : null, priceIncludesGst: value.priceIncludesGst ?? true,
      gstRate: new Prisma.Decimal(value.gstRate ?? 0), rfqOnly: value.rfqOnly ?? false,
    };
    validateBusiness(preview);
    sendData(req, res, priceProduct(preview, new Date()));
  });
  router.get("/products", async (req, res) => {
    const query = parse(adminQuery, req.query);
    const now = new Date();
    sendData(req, res, await productPage(get(), query, now, true, async (tx, ids) => {
      const products = await tx.product.findMany({ where: { id: { in: ids } }, include: cardProduct });
      const byId = new Map(products.map(product => [product.id, product]));
      return ids.flatMap(id => { const product = byId.get(id); return product ? [adminProduct(product, now)] : []; });
    }));
  });
  router.patch("/products/bulk-status", async (req, res) => {
    const { ids, change } = parse(bulkStatus, req.body);
    const actor = getIdentity(res).user.id;
    const result = await bulkProducts(get(), ids, change, actor);
    req.log.info({ actor, ids, action: "product.bulkStatus" });
    sendData(req, res, result);
  });
  router.post("/products", async (req, res) => {
    const actor = getIdentity(res).user.id;
    const product = await saveProduct(get(), parse(productFields, req.body), actor);
    req.log.info({ actor, productId: product.id, action: "product.create" });
    res.status(201);
    sendData(req, res, adminProduct(product, new Date()));
  });
  router.get("/products/:id", async (req, res) => {
    const product = await get().product.findUnique({ where: { id: id(req.params.id) }, include: fullProduct });
    if (!product) throw productMissing();
    sendData(req, res, adminProduct(product, new Date()));
  });
  for (const [path, schema] of [["", productFields.partial()], ["/status", changeStatus], ["/stock", changeStock]] as const) {
    router.patch("/products/:id" + path, async (req, res) => {
      const actor = getIdentity(res).user.id;
      const product = await saveProduct(get(), parse(schema as z.ZodType<ProductInput>, req.body), actor, id(req.params.id));
      req.log.info({ actor, productId: product.id, action: "product.update" + path });
      sendData(req, res, adminProduct(product, new Date()));
    });
  }
  router.post("/products/:id/duplicate", async (req, res) => {
    const actor = getIdentity(res).user.id;
    const copy = await duplicateProduct(get(), id(req.params.id), actor);
    req.log.info({ actor, productId: copy.id, action: "product.duplicate" });
    res.status(201);
    sendData(req, res, adminProduct(copy, new Date()));
  });
  router.delete("/products/:id", async (req, res) => {
    const productId = id(req.params.id);
    const deleted = await get().$transaction(async tx => {
      const product = await lockProduct(tx, productId);
      if (product.status === "PUBLISHED" || product.publishedAt) throw new ApiError(409, "PRODUCT_HAS_HISTORY", "Archive a product that has been published");
      return tx.product.delete({ where: { id: productId }, include: { images: true, documents: true } });
    }).catch(translateProductError);
    await cleanupProductFiles(deleted.images.map(file => file.path), deleted.documents.map(file => file.path));
    req.log.info({ actor: getIdentity(res).user.id, productId, action: "product.delete" });
    sendData(req, res, { deleted: true });
  });

  router.get("/specification-templates", async (req, res) => {
    const query = parse(z.strictObject({ subcategoryId: z.uuid().optional() }), req.query);
    const templates = await get().specificationTemplate.findMany({
      where: query, orderBy: { name: "asc" }, include: { fields: { orderBy: [{ position: "asc" }, { name: "asc" }] } },
    });
    sendData(req, res, templates);
  });
  router.get("/specification-templates/:id", async (req, res) => {
    const template = await get().specificationTemplate.findUnique({ where: { id: id(req.params.id) }, include: { fields: { orderBy: { position: "asc" } } } });
    if (!template) throw new ApiError(404, "TEMPLATE_NOT_FOUND", "Specification template not found");
    sendData(req, res, template);
  });
  for (const method of ["post", "patch"] as const) {
    router[method]("/specification-templates" + (method === "patch" ? "/:id" : ""), async (req, res) => {
      const { fields, ...details } = parse(templateInput, req.body);
      const rebuilt = templateData(fields);
      const include = { fields: { orderBy: { position: "asc" as const } } };
      const d = get();
      const template = await (method === "post"
        ? d.specificationTemplate.create({ data: { ...details, fields: { create: rebuilt } }, include })
        : d.specificationTemplate.update({ where: { id: id(req.params.id) }, data: { ...details, fields: { deleteMany: {}, create: rebuilt } }, include }))
        .catch(translateProductError);
      req.log.info({ actor: getIdentity(res).user.id, templateId: template.id, action: "product.template." + method });
      if (method === "post") res.status(201);
      sendData(req, res, template);
    });
  }
  router.delete("/specification-templates/:id", async (req, res) => {
    const templateId = id(req.params.id);
    await get().specificationTemplate.delete({ where: { id: templateId } }).catch(translateProductError);
    req.log.info({ actor: getIdentity(res).user.id, templateId, action: "product.template.delete" });
    sendData(req, res, { deleted: true });
  });
  return router;
}

export function productsPublicRouter(db?: PrismaClient) {
  const router = Router();
  const get = () => database(db);
  router.use("/products", noStore);
  const limiter = rateLimit({
    windowMs: 60_000, limit: 45, standardHeaders: "draft-8", legacyHeaders: false,
    handler: (req, res) => sendError(req, res, new ApiError(429, "RATE_LIMITED", "Too many search requests")),
  });
  type Query = z.infer<typeof productQuery>;
  async function list(query: Query, related?: { id: string; brandId: string | null; subcategoryId: string | null }) {
    const now = new Date();
    return productPage(get(), query, now, false, async (tx, ids) => {
      const products = await tx.product.findMany({ where: { ...visibleProduct, id: { in: ids } }, include: cardProduct });
      const byId = new Map(products.map(product => [product.id, product]));
      return ids.flatMap(id => { const product = byId.get(id); return product ? [publicCard(product, now)] : []; });
    }, related);
  }
  async function find(value: unknown) {
    const slug = productSlug.safeParse(value);
    if (!slug.success) throw productMissing();
    const product = await get().product.findFirst({ where: { ...visibleProduct, slug: slug.data }, include: fullProduct });
    if (!product) throw productMissing();
    return product;
  }
  router.get("/products", async (req, res) => sendData(req, res, await list(parse(productQuery, req.query))));
  router.get("/products/featured", async (req, res) =>
    sendData(req, res, await list({ ...parse(productQuery, req.query), featured: true, sort: "order" })));
  router.get("/products/new-arrivals", async (req, res) =>
    sendData(req, res, await list({ ...parse(productQuery, req.query), newArrival: true, sort: "newest" })));
  router.get("/products/offers", async (req, res) =>
    sendData(req, res, await list({ ...parse(productQuery, req.query), onOffer: true, sort: "discount" })));
  router.get("/products/filters", async (req, res) =>
    sendData(req, res, await productFilters(get(), parse(productQuery, req.query), new Date())));
  router.get("/products/search/suggestions", limiter, async (req, res) => {
    const { search } = parse(z.strictObject({ search: z.string().trim().min(2).max(160) }), req.query);
    sendData(req, res, (await list(parse(productQuery, { search, limit: 6 }))).items);
  });
  router.get("/products/assets/:id", async (req, res) => {
    await sendAsset(get(), id(req.params.id), res, { download: req.query.download === "1" });
  });
  router.get("/products/:slug/related", async (req, res) => {
    const product = await find(req.params.slug);
    sendData(req, res, await list(parse(productQuery, { limit: 8 }), product));
  });
  router.get("/products/:slug", async (req, res) => sendData(req, res, publicDetail(await find(req.params.slug), new Date())));
  return router;
}
