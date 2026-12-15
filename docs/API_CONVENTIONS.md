# API conventions

Use the `/api/v1` prefix. The OpenAPI document is available at `/api/v1/openapi.json` and Swagger UI at `/api/v1/docs/`.

A successful JSON response includes `success`, `data`, and `requestId`. An error includes `success: false`, an `error` object with a stable `code` and human-readable `message`, and `requestId`. The server generates the ID and returns it in `X-Request-ID`. OpenAPI and Swagger use their native formats.

| Endpoint | Result |
| --- | --- |
| `GET /api/v1/health` | 200 with `data.status: "ok"` |
| `GET /api/v1/ready` | 200 with `data.status: "ready"` or 503 with `DATABASE_UNAVAILABLE` |

Status routes accept no query parameters and return `Cache-Control: no-store`. Use 400 for invalid input, 404 for unknown routes, 413 for oversized JSON, 429 for rate limiting, and 500 for unexpected errors. Read parsed input from `res.locals.validated` when using the Zod validation middleware.

## Authentication

Auth POST requests must use the configured `Origin` and include `X-VEYON-CSRF: 1`. Browser requests include credentials. Swagger UI hosted on a different origin can document these operations. Use the storefront or an API client with the configured Origin to exercise them. The API sets and clears session cookies. OAuth navigation endpoints redirect with HTTP 303. Token and identity responses use `Cache-Control: no-store`.

| Method and path | Result |
| --- | --- |
| GET `/auth/options` | Configured provider availability |
| POST `/auth/register` | 202 when the registration request is accepted |
| POST `/auth/login` | Session cookies and user identity |
| GET `/auth/google` | Start Google authorization |
| GET `/auth/google/callback` | Complete authorization and redirect |
| POST `/auth/google/link` | Return the Google URL after customer password confirmation |
| POST `/auth/refresh` | Rotate credentials and return user identity |
| POST `/auth/logout` | Revoke the current session and clear cookies |
| GET `/auth/me` | Active access-token identity |
| GET `/auth/session` | Active identity for page guards, using an access or current refresh credential |
| POST `/auth/forgot-password` | 202 for an accepted reset request |
| POST `/auth/reset-password` | Consume a reset token and revoke previous sessions |
| POST `/auth/verify-email` | Consume a verification token |
| POST `/auth/resend-verification` | 202 for an accepted verification request |
| GET `/admin/session` | Active staff identity after access-token and role checks |

See [Authentication](AUTHENTICATION.md) for session behavior and provider configuration.

## Catalogue taxonomy

All paths below are relative to `/api/v1`. Management requests require an active `SUPER_ADMIN` access session. All management writes require the configured storefront Origin and `X-VEYON-CSRF: 1`.

| Method and path | Purpose |
| --- | --- |
| GET, POST `/admin/categories` | List or create categories |
| GET, PATCH, DELETE `/admin/categories/:id` | Read, edit or delete an unreferenced category |
| PATCH `/admin/categories/:id/status` | Set category publication status |
| GET, POST `/admin/subcategories` | List or create subcategories |
| GET, PATCH, DELETE `/admin/subcategories/:id` | Read, edit or delete a subcategory |
| PATCH `/admin/subcategories/:id/status` | Set subcategory publication status |
| GET `/admin/catalog/summary`, `/admin/catalog/options`, `/admin/catalog/parents` | Dashboard totals, upload availability and parent choices |
| POST `/admin/catalog/images` | Upload a raw PNG, JPEG or WebP body |
| GET `/categories` | List published categories with published children |
| GET `/categories/:slug` | Read a published category |
| GET `/categories/:slug/subcategories` | List published subcategories under a published parent |

List responses contain `items`, `total`, `page`, and `limit` inside the normal data envelope. Supported list filters include `search` and `sort` with values `order`, `name`, and `newest`. Admin lists accept `status`, and the admin subcategory list accepts `categoryId`. The dedicated status routes take `{ "active": true }` or `{ "active": false }`. Duplicate slugs and attempts to delete referenced categories return 409. See [catalogue setup](CATEGORY_MANAGEMENT.md).

## Brands

| Method and path under `/api/v1` | Purpose |
| --- | --- |
| GET, POST `/admin/brands` | List or create brands |
| GET `/admin/brands/summary` | Totals and upload availability |
| GET, PATCH, DELETE `/admin/brands/:id` | View, edit or delete an unreferenced brand |
| PATCH `/admin/brands/:id/status` | Set active status with an `active` boolean |
| POST, DELETE `/admin/brands/:id/images/:kind` | Upload/replace or remove `logo` or `banner`; uploads use a raw image body |
| GET `/brands` | List active brands |
| GET `/brands/featured` | List active featured brands by display order |
| GET `/brands/:slug` | Read an active brand |

Brand lists use the same pagination envelope as categories. Filters include `search`, `letter` (A–Z), `featured` (`true`/`false`), and `sort` (`order`, `name`, `name-desc`, `newest`). The admin list also accepts `status`. The featured route fixes featured status and display ordering. Brand mutations require a valid Super Admin session, the configured Origin and `X-VEYON-CSRF: 1`. Name and slug conflicts return 409. Unknown and inactive public slugs return 404. See [brand setup](BRAND_MANAGEMENT.md).

## Products

Every path is relative to `/api/v1`. Admin requests require a live Super Admin session. Writes require the storefront Origin and `X-VEYON-CSRF: 1`. Currency input and output use decimal strings. File uploads send a raw image or PDF body with the corresponding Content-Type.

| Method and path | Purpose |
| --- | --- |
| GET, POST `/admin/products` | List or create |
| GET, PATCH, DELETE `/admin/products/:id` | Read, edit, or delete a never-published product |
| GET `/admin/products/options`, `/admin/products/summary` | Relationship choices, storage capability and counts |
| POST `/admin/products/price-preview` | Preview effective price, GST and savings |
| PATCH `/admin/products/:id/status`, `/admin/products/:id/stock` | Update status or stock |
| PATCH `/admin/products/bulk-status` | Update up to 50 products in one transaction |
| POST `/admin/products/:id/duplicate` | Copy metadata and specifications as a draft |
| POST `/admin/products/:id/images`, `/admin/products/:id/documents` | Upload an image or PDF |
| PATCH `/admin/products/:id/images/reorder` | Set image order using the complete `ids` array |
| PATCH, DELETE `/admin/products/:id/images/:imageId`, `/admin/products/:id/documents/:documentId` | Edit metadata, replace a file, or remove it |
| GET `/admin/products/:id/assets/:assetId` | Preview product media as Super Admin |
| GET, POST `/admin/specification-templates` | List or create templates |
| GET, PATCH, DELETE `/admin/specification-templates/:id` | Read, replace or remove a template |
| GET `/products`, `/products/featured`, `/products/new-arrivals`, `/products/offers` | Published product pages |
| GET `/products/filters`, `/products/search/suggestions` | Facet counts and exact-match-ranked suggestions |
| GET `/products/:slug`, `/products/:slug/related` | Published product details and related products |
| GET `/products/assets/:id` | Stream an approved asset. Add `download=1` for an attachment. |

Lists use the normal `items`, `total`, `page`, `limit` envelope. Query parameters include `search`, `searchBy`, `category`, `subcategory`, `brand`, `minPrice`, `maxPrice`, `availability`, `inStock`, `featured`, `onOffer`, `newArrival`, `sort`, and `specifications`. Send specifications as a JSON array of `{ "key": "...", "value": "..." }` pairs from the filters response. Multiple values within one specification are alternatives. Different specifications combine with AND. A subcategory can use `parent-slug/subcategory-slug` to resolve duplicate subcategory slugs across parents. See the [Product Management guide](PRODUCT_MANAGEMENT.md).
