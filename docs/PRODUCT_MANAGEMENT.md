# Product management and discovery

## Local setup

Run from the workspace root and check that `DIRECT_URL` points to the database you intend to migrate.

```powershell
npm run db:deploy -w server
npm run db:generate -w server
npm run dev
```

For separate terminals, use `npm run dev:server` and `npm run dev:client`. Use `npm run build` before running production start scripts. The migration `20261211000600_product_catalogue` adds product, image, document, specification, and template tables. It adds database checks, indexes and restrictive brand and subcategory foreign keys. Existing account and catalogue records are preserved.

## Workflow and pages

| URL | Use |
| --- | --- |
| `/admin/products` | Search, filter, view, bulk status changes and stock updates |
| `/admin/products/new` | Create a draft or publish a complete product |
| `/admin/products/[id]` | Edit all sections and manage image and PDF files |
| `/admin/specification-templates` | Create or update reusable fields for each subcategory |
| `/products` | Shared catalogue and URL-based filters |
| `/products/[productSlug]` | Pricing, images, specifications, documents, and related products |
| `/categories/[categorySlug]` | Products under an active parent category |
| `/categories/[categorySlug]/[subcategorySlug]` | Products scoped to the selected subcategory |
| `/brands/[brandSlug]` | Products scoped to the selected brand |

Use a Super Admin [account](CATEGORY_MANAGEMENT.md#provision-the-first-super-admin). Select a category to narrow the subcategory choices. Products store the subcategory and brand IDs. The API derives the parent category. For drafts, the product name is the required field. A published product needs a brand, subcategory and MPN. Priced products additionally need MRP and selling price. An enabled offer on a priced product needs an amount and a valid date range. Select a pricing tab to see the automatic backend preview. Offer date inputs display in the browser's local time zone and are stored as timestamps.

Duplicate creates a draft with a new SKU and slug and a blank MPN. Specifications and editable details are copied. Upload independent media for the copy. The first publication establishes history. Archive products with publication history. The API permits permanent removal of eligible never-published records, including their owned files.

Create a specification template for a subcategory, then select it in a product to see available fields. Numeric values use decimal normalization, boolean values use true/false, and option fields use the template choices. A filter key combines normalized group, name and unit. Product values are snapshots that remain on their products when the template changes.

## Prices, visibility, and search

The storefront header includes product search, account and shopping actions, and links to products, categories and brands. The Categories menu lists published categories and closes on selection, outside click, or Escape.

The storefront catalog uses a filter sidebar on desktop and a filter dialog on narrow screens. Active filter chips can be removed individually. Search field, sorting, grid or list layout, and filters are stored in the URL, so a catalog selection can be shared or reopened.

Decimal arithmetic supplies the effective amount, savings, integer discount and GST. Listed, filtered and sorted prices include GST. An offer starts at its start timestamp and ends at its end timestamp. Only active published products in active brands, subcategories and categories are public. RFQ-only results provide the label and omit pricing. A product qualifies as stocked when its available quantity can meet MOQ. Search uses PostgreSQL, with exact SKU and MPN matches prioritized. Public list APIs use a bounded page size. Storefront product queries refresh periodically while visible and the API sends fresh offer calculations.

## Supabase Storage

In the Supabase Dashboard, open **Storage → New bucket** and create these two buckets with **Public bucket disabled**.

| Bucket | Allowed MIME types | Default file size limit |
| --- | --- | --- |
| `product-images` | `image/jpeg`, `image/png`, `image/webp` | 5 MiB |
| `product-documents` | `application/pdf` | 12 MiB |

Keep end-user Storage policies for these buckets closed. The existing Express process uses the server-side secret or legacy service-role key. Add no anonymous read/write policies. The public media API checks the product publication state before streaming the authorized object from Storage. The admin media API uses the current Super Admin session. Direct bucket URLs are private.

Set these server environment variables:

```dotenv
SUPABASE_URL=
SUPABASE_STORAGE_KEY=
SUPABASE_PRODUCT_IMAGES_BUCKET=product-images
SUPABASE_PRODUCT_DOCUMENTS_BUCKET=product-documents
PRODUCT_IMAGE_MAX_BYTES=5242880
PRODUCT_PDF_MAX_BYTES=12582912
```

Use the same or higher bucket size limit as the configured API limit. Store files first on an existing product. An unsuccessful attachment removes the newly uploaded file when Storage is reachable. Replacement commits the new reference before removing the previous object. Cleanup failures log the exact generated object path for reconciliation. Product edits and browsing work with no storage credentials. [Supabase Storage access control](https://supabase.com/docs/guides/storage/security/access-control)

See [Product API conventions](API_CONVENTIONS.md#products) and Swagger at `/api/v1/docs/`.
