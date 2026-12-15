# Order management

Customers can place a reviewed order from [Checkout](http://localhost:3000/checkout), view [My Orders](http://localhost:3000/account/orders), and open a confirmation at `/orders/:orderNumber/confirmation`. Super Admins manage the order lifecycle from the [order overview](http://localhost:3000/admin/orders). Checkout creates order records when COD is configured and eligible in production.

## Setup

```powershell
npm run db:deploy -w server
npm run db:generate -w server
npm run dev
```

In [Commerce Settings](http://localhost:3000/admin/commerce-settings), configure the seller, tax, shipping, and COD eligibility. Configure order limits, shipping methods and zones, exclusions, and fees to match what your team can deliver. Production checkout offers COD only. The legacy bank transfer flow remains available in development when configured.

## Super Admin fulfillment and COD

1. Confirm or reject the order from its detail page. Start processing and use the packing controls to capture package details. Download the packing slip after packing.
2. Record the dispatch or pickup arrangements. Dispatch consumes allocated stock once. Customer pickup keeps stock allocated until handover. Record delivery, failed attempts, or return-to-origin separately. Only quantities confirmed as sellable during inspection return to stock.
3. After delivery, record each COD receipt using its provider reference. Verify the receipt separately to apply it to the order balance. Partial verified receipts leave the remaining amount outstanding. Rejections and allowed reversals preserve the audit history.
4. Track remittances under **Payments → Settlements** and review unmatched amounts under **Payments → Reconciliation**. Settlement verification reconciles already verified collections. Complete the order after delivery and full payment verification.

Set `COD_REQUIRE_SECOND_REVIEWER=1` when two distinct Super Admins should record and verify collections or settlements. The default permits a single Super Admin to perform both steps. Use the customer-visible note option only for information intended for the buyer. Internal activity and financial reconciliation remain admin-only.

## Order lifecycle

- A bank transfer order begins as `PENDING_PAYMENT` with payment `PENDING` and fulfillment `UNFULFILLED`. Its deadline defaults to 24 hours and can be changed in Commerce Settings. The timer releases unpaid stock after the deadline and records `EXPIRED`.
- A COD order begins as `PLACED`, with payment `PENDING_COLLECTION` and fulfillment `ALLOCATED`. The policy requires tracked stock available in full, an eligible shipping method, and delivery within the configured restrictions.
- Customers can cancel unpaid orders before fulfillment advances. Cancellation releases committed quantities and records a history event. Paid cancellation requires future refund handling.
- COD payment status changes only when a collection is verified or a verification is reversed. Delivery and settlement have independent states.

An order creation request uses `{ checkoutId, revision, key }`. The customer and UUID key identify a retry. A mismatched fingerprint is rejected, and a unique checkout reference prevents multiple orders even across tabs with different keys. The server locks the customer and each product in ID order before recalculating checkout. It verifies the approved quote and operational payment method. The yearly transaction counter generates references like `VEY-ORD-2026-000001` using Asia/Kolkata. Gaps and cancelled references are never reused. Creation, stock movements, cart quantity subtraction, events, and checkout consumption commit together. Buy Now preserves the cart.

Commercial snapshots include the seller, shipping and billing information, addresses, GST details, item prices, images and warranty data. Historical amounts are computed at placement and displayed from snapshots. Order image reads authorize the order and use the captured object path. Replacing a catalog image retains objects referenced by existing orders.

## REST API

All paths are under `/api/v1`. Customer requests require their customer session. Admin requests require Super Admin. Writes use the standard storefront origin and CSRF header. Private responses use no-store.

| Method | Path | Purpose |
| --- | --- | --- |
| GET / POST | `/orders` | List owned orders or place one from a reviewed checkout |
| GET | `/orders/:orderNumber` | Owned order details |
| GET | `/orders/:orderNumber/timeline` | Status history |
| GET | `/orders/:orderNumber/cancellation-eligibility` | Check if full cancellation is supported |
| POST | `/orders/:orderNumber/cancel` | Cancel with a reason |
| POST | `/orders/:orderNumber/buy-again` | Add eligible historical quantities at current catalog prices |
| GET | `/admin/orders`, `/summary`, `/:orderNumber` | Super Admin list, aggregate metrics and detail |

Order lists accept pagination, date range, number search, order status, payment status and sort. Admin search also matches customer name. [OpenAPI](http://localhost:5000/api/v1/docs/) documents request schemas and status codes. See [inventory management](INVENTORY_MANAGEMENT.md) for stock and worker operations.

## Verification

Run `npm test -w server`. PostgreSQL integration tests require a migrated disposable localhost `veyon_auth_test` database via `AUTH_TEST_DATABASE_URL`. Tests use independent customers and real transactions to check overselling, retry recovery, historical snapshots, cancellation, expiration and conversion. No real payment is created during verification.
