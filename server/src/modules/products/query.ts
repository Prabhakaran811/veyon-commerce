import type { z } from "zod";
import { Prisma, type PrismaClient } from "../../generated/prisma/client";
import type { adminQuery } from "./schemas";
import { grossSql, offerSql, stockSql } from "./pricing";

type Query = z.infer<typeof adminQuery>;
const escapeLike = (text: string) => text.replace(/[\\%_]/g, "\\$&");
const predicate = (conditions: Prisma.Sql[]) => conditions.length ? Prisma.sql`WHERE ${Prisma.join(conditions, " AND ")}` : Prisma.empty;
const sort = {
  relevance: Prisma.sql`relevance DESC, "displayOrder", lower(name), id`,
  "price-asc": Prisma.sql`gross ASC NULLS LAST, lower(name), id`,
  "price-desc": Prisma.sql`gross DESC NULLS LAST, lower(name), id`,
  "name-asc": Prisma.sql`lower(name), id`,
  "name-desc": Prisma.sql`lower(name) DESC, id`,
  newest: Prisma.sql`coalesce("publishedAt", "createdAt") DESC, id`,
  discount: Prisma.sql`discount DESC NULLS LAST, lower(name), id`,
  order: Prisma.sql`"displayOrder", lower(name), id`,
};

export function selection(q: Query, now: Date, admin: boolean, related?: { id: string; brandId: string | null; subcategoryId: string | null }) {
  const term = q.search.trim();
  const text = "%" + escapeLike(term) + "%";
  const mpn = term.normalize("NFKC").toLowerCase().replace(/\s+/g, " ");
  const noScope = [] as Prisma.Sql[];
  const conditions = admin ? noScope : [Prisma.sql`p.status = 'PUBLISHED' AND p.active AND b.active AND s.active AND c.active`];
  if (q.status && admin) conditions.push(Prisma.sql`p.status::text = ${q.status}`);
  if (q.category) conditions.push(Prisma.sql`c.slug = ${q.category}`);
  if (q.subcategory) {
    const [parent, child] = q.subcategory.split("/");
    conditions.push(child ? Prisma.sql`c.slug = ${parent} AND s.slug = ${child}` : Prisma.sql`s.slug = ${parent}`);
  }
  if (q.brand) conditions.push(Prisma.sql`b.slug = ${q.brand}`);
  if (q.featured !== undefined) conditions.push(Prisma.sql`p.featured = ${q.featured}`);
  if (q.newArrival !== undefined) conditions.push(Prisma.sql`p."newArrival" = ${q.newArrival}`);
  if (term) {
    const search = {
      name: Prisma.sql`p.name ILIKE ${text}`,
      sku: Prisma.sql`p.sku ILIKE ${text}`,
      mpn: Prisma.sql`p.mpn ILIKE ${text}`,
      all: Prisma.sql`(p.sku = ${term.toUpperCase()} OR p."mpnKey" = ${mpn}
        OR to_tsvector('simple'::regconfig, p.name || ' ' || p.sku || ' ' || coalesce(p.mpn, '') || ' ' || coalesce(p.model, '') || ' ' || coalesce(p.keywords, ''))
          @@ plainto_tsquery('simple'::regconfig, ${term})
        OR concat_ws(' ', p.name, p.sku, p.mpn, p.model, p.keywords, p."shortDescription", b.name, s.name, c.name) ILIKE ${text})`,
    };
    conditions.push(search[q.searchBy]);
  }
  for (const key of new Set(q.specifications.map(spec => spec.key))) {
    const values = q.specifications.filter(spec => spec.key === key).map(spec => spec.value);
    conditions.push(Prisma.sql`EXISTS (SELECT 1 FROM "ProductSpecification" ps
      WHERE ps."productId" = p.id AND ps.filterable AND ps.key = ${key} AND ps."valueKey" IN (${Prisma.join(values)}))`);
  }
  if (related) conditions.push(Prisma.sql`p.id <> ${related.id}::uuid AND
    (p."subcategoryId" = ${related.subcategoryId}::uuid OR p."brandId" = ${related.brandId}::uuid)`);
  const rank = related ? Prisma.sql`(CASE WHEN p."subcategoryId" = ${related.subcategoryId}::uuid THEN 2 ELSE 0 END +
    CASE WHEN p."brandId" = ${related.brandId}::uuid THEN 1 ELSE 0 END)`
    : term ? Prisma.sql`(CASE WHEN p.sku = ${term.toUpperCase()} OR p."mpnKey" = ${mpn} THEN 3
      WHEN lower(p.name) = lower(${term}) THEN 2 WHEN p.name ILIKE ${escapeLike(term) + "%"} THEN 1 ELSE 0 END)` : Prisma.sql`0`;
  const onOffer = offerSql(now);
  const effective = Prisma.sql`CASE WHEN ${onOffer} THEN p."offerPrice" ELSE p."sellingPrice" END`;
  const derived: Prisma.Sql[] = [];
  if (q.minPrice !== undefined) derived.push(Prisma.sql`gross >= ${q.minPrice}::numeric`);
  if (q.maxPrice !== undefined) derived.push(Prisma.sql`gross <= ${q.maxPrice}::numeric`);
  if (q.availability) derived.push(Prisma.sql`stock = ${q.availability}`);
  if (q.inStock !== undefined) derived.push(Prisma.sql`(stock IN ('IN_STOCK', 'LIMITED_STOCK')) = ${q.inStock}`);
  if (q.onOffer !== undefined) derived.push(Prisma.sql`"onOffer" = ${q.onOffer}`);
  return Prisma.sql`WITH priced AS (
    SELECT p.id, p.name, p."displayOrder", p."createdAt", p."publishedAt", p.status,
      c.slug AS category, c.name AS "categoryName", s.slug AS subcategory, s.name AS "subcategoryName",
      b.slug AS brand, b.name AS "brandName", ${rank} AS relevance,
      ${stockSql} AS stock, ${onOffer} AS "onOffer",
      CASE WHEN NOT p."rfqOnly" THEN ${grossSql(effective)} END AS gross,
      CASE WHEN NOT p."rfqOnly" THEN ${grossSql(Prisma.sql`p.mrp`)} END AS "grossMrp"
    FROM "Product" p LEFT JOIN "Brand" b ON p."brandId" = b.id
    LEFT JOIN "Subcategory" s ON p."subcategoryId" = s.id
    LEFT JOIN "Category" c ON s."categoryId" = c.id
    ${predicate(conditions)}
  ), selected AS (
    SELECT *, CASE WHEN "grossMrp" > 0 THEN floor(greatest(0, "grossMrp" - gross) * 100 / "grossMrp") END AS discount
    FROM priced ${predicate(derived)}
  )`;
}

export async function productPage<T>(
  db: PrismaClient, q: Query, now: Date, admin: boolean,
  read: (tx: Prisma.TransactionClient, ids: string[]) => Promise<T[]>,
  related?: { id: string; brandId: string | null; subcategoryId: string | null },
) {
  const cte = selection(q, now, admin, related);
  return db.$transaction(async tx => {
    const [{ ids, total }] = await tx.$queryRaw<{ ids: string[]; total: number }[]>`${cte}
      SELECT coalesce((SELECT array_agg(id) FROM
        (SELECT id FROM selected ORDER BY ${sort[q.sort]} LIMIT ${q.limit} OFFSET ${(q.page - 1) * q.limit}) page), ARRAY[]::uuid[]) AS ids,
        (SELECT count(*)::int FROM selected) AS total`;
    const items = ids.length ? await read(tx, ids) : [];
    return { items, total, page: q.page, limit: q.limit };
  }, { isolationLevel: "RepeatableRead" });
}

type Option = { value: string; label: string; count: number };
type SpecificationOption = { key: string; group: string; name: string; unit: string | null; value: string; label: string; count: number };

export async function productFilters(db: PrismaClient, q: Query, now: Date) {
  // Scope option counts to the result set, while leaving selected specification alternatives available.
  const cte = selection({ ...q, specifications: [] }, now, false);
  const [result] = await db.$queryRaw<{
    categories: Option[]; subcategories: Option[]; brands: Option[]; availability: Option[];
    specifications: SpecificationOption[]; min: string | null; max: string | null;
  }[]>`${cte}, facets AS (
    SELECT 'category' AS kind, category AS value, min("categoryName") AS label, count(*)::int AS count FROM selected GROUP BY category
    UNION ALL SELECT 'subcategory', category || '/' || subcategory, min("subcategoryName"), count(*)::int FROM selected GROUP BY category, subcategory
    UNION ALL SELECT 'brand', brand, min("brandName"), count(*)::int FROM selected GROUP BY brand
    UNION ALL SELECT 'availability', stock, stock, count(*)::int FROM selected GROUP BY stock
  ), specs AS (
    SELECT ps.key, min(ps."group") AS "group", min(ps.name) AS name, min(ps.unit) AS unit,
      ps."valueKey" AS value, min(ps.value) AS label, count(*)::int AS count
    FROM selected JOIN "ProductSpecification" ps ON ps."productId" = selected.id
    WHERE ps.filterable GROUP BY ps.key, ps."valueKey"
    ORDER BY count DESC, ps.key, ps."valueKey" LIMIT 300
  )
  SELECT
    coalesce((SELECT jsonb_agg(to_jsonb(facets) - 'kind' ORDER BY label) FROM facets WHERE kind = 'category'), '[]') AS categories,
    coalesce((SELECT jsonb_agg(to_jsonb(facets) - 'kind' ORDER BY label) FROM facets WHERE kind = 'subcategory'), '[]') AS subcategories,
    coalesce((SELECT jsonb_agg(to_jsonb(facets) - 'kind' ORDER BY label) FROM facets WHERE kind = 'brand'), '[]') AS brands,
    coalesce((SELECT jsonb_agg(to_jsonb(facets) - 'kind' ORDER BY label) FROM facets WHERE kind = 'availability'), '[]') AS availability,
    coalesce((SELECT jsonb_agg(specs ORDER BY "group", name, label) FROM specs), '[]') AS specifications,
    (SELECT min(gross)::text FROM selected) AS min, (SELECT max(gross)::text FROM selected) AS max`;
  return result;
}

export async function productSummary(db: PrismaClient, now: Date) {
  const cte = selection({ search: "", searchBy: "all", page: 1, limit: 20, sort: "order", specifications: [] }, now, true);
  const [summary] = await db.$queryRaw<Record<string, number>[]>`${cte}
    SELECT count(*)::int AS total, count(*) FILTER (WHERE status = 'PUBLISHED')::int AS published,
      count(*) FILTER (WHERE status = 'DRAFT')::int AS draft,
      count(*) FILTER (WHERE "onOffer")::int AS offers,
      count(*) FILTER (WHERE stock = 'IN_STOCK')::int AS "inStock",
      count(*) FILTER (WHERE stock = 'LIMITED_STOCK')::int AS "lowStock",
      count(*) FILTER (WHERE stock = 'OUT_OF_STOCK')::int AS "outOfStock"
    FROM selected`;
  return summary;
}
