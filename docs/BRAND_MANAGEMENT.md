# Brand management and Shop by Brand

Brands are independent catalogue records. Products can later reference `Brand.id` and `Subcategory.id` through separate foreign keys. Use a restrictive product-to-brand foreign key so referenced brands can be deactivated and cannot be deleted through the catalogue API.

## Database and setup

Run from the workspace root against the intended database:

```powershell
npm run db:deploy -w server
npm run db:generate -w server
```

Migration `20261211000500_brand_catalogue` adds the Brand table, unique slug and normalized name indexes, publication and ordering indexes, and row-level security. The backend computes the normalized name with Unicode NFKC normalization and lowercase conversion. The existing database records are untouched. The brand table stores relative logo and banner object paths. The API resolves them to public image URLs.

For optional sample records, set `NODE_ENV=development` and direct `DATABASE_URL` to the intended development database, then run `npm run db:seed:brands -w server`. The command inserts the 30 listed manufacturers, with four featured for development. Existing matching rows keep their edits. Seed records contain no logos, authorizations or fabricated product counts.

## Pages and access

- `/admin/brands` provides totals, filters, create, view, edit, publication status and deletion. Use an existing Super Admin account. See [Super Admin setup](CATEGORY_MANAGEMENT.md#provision-the-first-super-admin).
- `/brands` provides Shop by Brand, name search, A–Z filtering, featured cards and pagination.
- `/brands/[brandSlug]` presents the brand and an empty product listing until products are published.
- The homepage loads featured brands dynamically. Brand mutations invalidate shared TanStack Query brand keys. Browsing sessions pick up changes on refresh.

## Images

Create a public Supabase bucket named `brand-images` or set `SUPABASE_BRAND_BUCKET` to another public bucket. Keep `SUPABASE_URL` and `SUPABASE_STORAGE_KEY` on Express only. The latter accepts a server secret key or legacy service-role key. Set the bucket's file limit to 2 MB and allow `image/png`, `image/jpeg` and `image/webp`. Only Super Admin sessions can upload through the application. [Supabase uploads](https://supabase.com/docs/guides/storage/uploads/standard-uploads) · [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys)

Save a brand first, then upload or replace its logo and banner from the editor. Images are stored under `brands/logos/` and `brands/banners/`. The backend commits the new reference before cleaning up its predecessor. Cleanup failures are logged for reconciliation. Image visibility follows the public bucket policy. The storefront hides inactive brand records and their image links. Image-free records remain usable without storage.

## Product integration

The brand details page locks the shared product catalogue to the resolved brand slug. Product filters, sorting and search apply within that scope. Brand counts include active published products connected to active categories and subcategories. See [Product Management](PRODUCT_MANAGEMENT.md).

See [API conventions](API_CONVENTIONS.md#brands) for endpoints and filters.
