# Category and subcategory management

The existing storefront and staff dashboard share one Next.js application. Only an authenticated `SUPER_ADMIN` can manage the category catalogue. Staff users with the `ADMIN` role retain access to the existing dashboard and do not have management permissions for these records.

## Apply the migration

Configure the existing PostgreSQL environment variables before applying the migration. Keep `DATABASE_URL` for application traffic and `DIRECT_URL` for Prisma migration traffic.

```powershell
npm run db:deploy -w server
npm run db:generate -w server
```

The additive migration `20261211000300_category_catalogue` creates `Category` and `Subcategory`. It leaves the authentication tables intact. Category slugs are globally unique. Subcategory slugs are unique within the parent. The foreign key restricts deletion of a parent with children. Keep referenced categories inactive when they should disappear from the storefront. The future Product schema can reference `Subcategory.id` with a restrictive foreign key.

## Provision the first Super Admin

For a dedicated username and password, set `SUPER_ADMIN_USERNAME`, `SUPER_ADMIN_EMAIL` and `SUPER_ADMIN_PASSWORD` in the private `server/.env`. Use a dedicated email address you control and a password of at least 16 characters. The username is case-insensitive and supports 3 to 40 letters, digits, dots, underscores and hyphens, starting with a letter or digit.

After applying migrations, run `npm run auth:provision-super-admin -w server` from the workspace root. It creates a verified Super Admin with a hashed password. It refuses to take over an existing username or email. Running it again for the same account preserves the stored password. Remove `SUPER_ADMIN_PASSWORD` from `server/.env` after provisioning, then sign in with the username and password.

### Existing verified accounts

Create a dedicated account with email and password. Verify its email through the existing registration flow. Use an authenticated database administrator session against the intended database. Review the exact account ID before assigning the role. For example, in an authorized SQL editor:

```sql
SELECT "id", "email", "role", "emailVerifiedAt", "status",
       "passwordHash" IS NOT NULL AS "hasPassword"
FROM "User"
WHERE "email" = '<verified-admin-email>';

UPDATE "User"
SET "role" = 'SUPER_ADMIN', "updatedAt" = CURRENT_TIMESTAMP
WHERE "id" = '<reviewed-user-uuid>'::uuid
  AND "email" = '<verified-admin-email>'
  AND "role" = 'CUSTOMER'
  AND "emailVerifiedAt" IS NOT NULL
  AND "passwordHash" IS NOT NULL
  AND "status" = 'ACTIVE'
RETURNING "id", "email", "role";
```

Sign in with the account password to use the management pages. Public registration always assigns the customer role. Use the database audit facilities available to your organization to record this privileged change.

## Pages

| URL | Purpose |
| --- | --- |
| `/admin/dashboard` | Catalogue totals for the Super Admin |
| `/admin/categories` | Category search, filtering, sorting and management |
| `/admin/categories/[id]` | Parent details and management of its subcategories |
| `/admin/subcategories` | Subcategory management with parent filtering |
| `/categories` | Published categories and their published subcategories |
| `/categories/[categorySlug]` | Category description and subcategory links |
| `/categories/[categorySlug]/[subcategorySlug]` | Subcategory description and product empty state |

Changes invalidate the shared TanStack Query catalogue keys. Other sessions pick up changes when queries refresh. Public detail pages fetch current API data. A subcategory is visible only while both it and its parent are active. Counts reflect published, active products with active brands in the visible hierarchy. See [Product Management](PRODUCT_MANAGEMENT.md).

## Optional category images

Create a public Supabase Storage bucket named `category-images` or set a different `SUPABASE_CATEGORY_BUCKET`. Set `SUPABASE_URL` and `SUPABASE_STORAGE_KEY` on Express only. Use a server-side Supabase secret or legacy service-role key. The upload accepts PNG, JPEG and WebP up to 2 MB and checks file signatures. The server generates object names. Category records store relative object paths. Use the Storage console to review and clean up unreferenced objects after edits or failed saves. Category management also works without storage settings. [Supabase Storage uploads](https://supabase.com/docs/guides/storage/uploads/standard-uploads)

## Development seed and tests

Set `DATABASE_URL` to your intended development PostgreSQL database with the migration applied and `NODE_ENV=development`. Then run:

```powershell
npm run db:seed:categories -w server
```

The explicit seed inserts five main categories and eight industrial automation subcategories. It preserves changes to existing rows with matching slugs. The production migration contains no seed records.

For DB-backed tests, apply the migration to a disposable loopback database named `veyon_auth_test`, set `AUTH_TEST_DATABASE_URL`, and run `npm test`. See [Authentication tests](AUTHENTICATION.md#manual-verification) for the local integration test environment.
