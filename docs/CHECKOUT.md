# Checkout and order review

Customers can select eligible items in the [cart](http://localhost:3000/cart) or choose Buy Now from a product page. Authentication returns the customer to [checkout](http://localhost:3000/checkout). A tab-local pointer and intent retain product identifiers, expected quantities and a retry token across sign-in and reload. Private addresses and billing information remain on the server.

## Setup

```powershell
npm run db:deploy -w server
npm run db:generate -w server
npm run dev
```

The additive migration `20261212000900_checkout_review` creates `CheckoutSession`, `CheckoutItem`, and `CommerceSettings`. It adds foreign keys, quantity and unique-item constraints, indexes, and access restrictions for public Supabase API roles. Customer ownership comes from the existing session. Address and billing identifiers are reloaded using that ownership on every quote, so deleting a saved record blocks review until it is replaced. Product foreign keys preserve checkout references.

No new environment variables are needed. Sign in as Super Admin and open [Commerce Settings](http://localhost:3000/admin/commerce-settings). Enter the actual seller identity and GST details, verify the dispatch location, then activate shipping zones and their methods. Configure tax treatment and any payment preferences your team wants to offer during review. Payment processing is unavailable. Changes record the latest admin, timestamp and revision, and emit an audit event without seller or customer details.

## API

All routes below are relative to `/api/v1`. Customer routes require a customer session, and admin routes require Super Admin. Writes check the storefront origin and `X-VEYON-CSRF: 1`. Private responses use `Cache-Control: private, no-store`. [Swagger](http://localhost:5000/api/v1/docs/) provides request schemas.

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/checkout/sessions` | Start checkout from selected cart products or one Buy Now product. Retry with the same UUID token to recover the same session. |
| GET | `/checkout/sessions/:id` | Retrieve and recalculate the owned checkout |
| PATCH | `/checkout/sessions/:id/address`, `/billing`, `/items` | Change the delivery address, billing selection or Buy Now quantity |
| PATCH | `/checkout/sessions/:id/shipping`, `/payment-preference`, `/additional-information` | Choose a method, record a preference or save procurement details |
| GET | `/checkout/sessions/:id/summary`, `/shipping-methods` | Retrieve the current quote or eligible methods |
| POST | `/checkout/sessions/:id/validate`, `/review`, `/cancel` | Revalidate, mark ready for future order placement, or cancel |
| POST | `/shipping/check-serviceability`, `/shipping/calculate` | Check location rules or calculate shipping from an owned session |
| GET / PATCH | `/admin/commerce-settings` | Read or update versioned settings |
| GET / POST | `/admin/shipping-zones`, `/admin/shipping-methods` | List or create rules |
| GET / PATCH / DELETE | `/admin/shipping-zones/:id`, `/admin/shipping-methods/:id` | Read, update or remove one rule |
| GET / PATCH | `/admin/payment-methods`, `/admin/payment-methods/:id` | List preferences or update one type |

Checkout changes use a `{ version, value }` body. Review also requires the latest quote revision and acceptance of changed prices. Checkout defaults to 30 minutes and returns `EXPIRED` after the deadline. The UI offers a fresh session after expiration. Updates use a per-account transaction lock and a version check. Sessions remain separate from cart selections. Checkout performs no stock reservation or deduction.

## Tax and delivery

The current implementation covers standard direct domestic supply from one configured dispatch state that matches the seller's registered business state. For supported deliveries with matching billing and delivery states, the destination establishes place of supply. Same-state supply uses CGST with SGST or UTGST as applicable. Interstate delivery uses IGST. Pickup is supported within the dispatch state. Different billing and delivery states, interstate pickup, and seller registration/dispatch mismatches require manual review. The module also blocks taxable quotes for an unregistered seller. These rules cover the supported review scenarios. Have the configured treatment professionally validated before enabling real order placement. [CBIC IGST Act](https://cbic-gst.gov.in/hindi/IGST-bill-e.html)

The authoritative product pricing service determines current effective prices and offers. Decimal arithmetic separates tax from inclusive prices and adds tax to exclusive prices. The engine rounds each line to paise and splits any rounding remainder between the two intra-state components. Shipping charges are configured **before GST** and use their own configured rate. All threshold and discount comparisons use tax-exclusive product subtotals.

Matching zones rank exact PIN first, PIN range second and state third. Ties use lower priority numbers, then stable identifiers. Only active methods in the winning zone can apply. Thresholds identify free shipping and eligible order values. Delivery estimates are recorded by the administrator. No courier API is used.

Review marks a session `READY_FOR_ORDER`. Once an eligible bank transfer or cash on delivery method is configured, customers can place an order. [Order management](ORDER_MANAGEMENT.md) covers order creation and payment preparation.

## Verification

Run the server tests with `npm test -w server`. For database integration coverage set `AUTH_TEST_DATABASE_URL` to a migrated, disposable localhost PostgreSQL database named `veyon_auth_test`. Checkout tests cover idempotency, ownership, tax, shipping, price acknowledgement, expiration and stock/cart preservation.
