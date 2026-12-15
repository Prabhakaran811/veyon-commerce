# Inventory management

Open [Super Admin → Inventory Management](http://localhost:3000/admin/inventory) for stock overview, low stock, reservations and stock movements. Inventory is single-location and grouped by unit in summaries.

## Stock balances and migration

Migration `20261214001000_orders_inventory` adds order, order-item, order-event, order-request, yearly sequence and inventory movement tables. It adds reserved, allocated and backordered balances to Product. The existing Product quantity remains the available-to-sell balance, so catalog purchase eligibility and sorting continue to use the existing field. On hand is available plus reserved plus allocated. Backorders are separate from physical units.

Existing quantities remain intact. The migration records opening movements for stock-tracked products with nonzero quantities. The database checks nonnegative balances. Inventory operations use the existing Product row locks and append movements through a transactional database trigger. Existing product forms display stored stock and direct edits to Inventory Management. An administrator can add stock, remove it, correct on-hand quantity, or change the low-stock threshold with a reason. Adjustments preserve commitments. Catalog duplication starts with zero stock.

Bank transfer reserves physical units without deducting on hand. COD allocates available units without deducting on hand. Configured bank-transfer backorders hold a separate quantity and are never represented as in-stock items. Cancellation and expiry return held quantities exactly once. The verified-payment conversion helper preserves the available balance. Physical dispatch is a future operation.

## Worker

The API process runs the expiration worker immediately at startup and polls overdue PostgreSQL orders. The optional `INVENTORY_EXPIRATION_INTERVAL_MS` defaults to `60000` and accepts 5000–3600000. Checkout Commerce Settings controls bank reservation duration. The future online reservation duration is stored for the payment integration.

On restart, overdue unpaid orders remain in PostgreSQL and are picked up on the next sweep. Each transition locks its order row, rechecks the deadline and payment, then locks its products in deterministic ID order. It is safe for several PM2 API processes to see the same candidate. Repeated workers cannot release the same order twice. Events and failures use the existing structured logger.

## REST API

All routes require Super Admin authentication. Writes also require CSRF.

| Method | Path below `/api/v1/admin/inventory` | Purpose |
| --- | --- | --- |
| GET | `/`, `/summary`, `/low-stock` | Stock balances, groups by unit and low-stock views |
| GET | `/:productId` | Product inventory detail |
| POST | `/:productId/adjustments` | Reasoned add, remove, correction or threshold movement |
| PATCH | `/:productId/settings` | Tracking and backorder policy |
| GET | `/reservations` | Inspect active, converted, released and expired stock commitments |
| GET | `/movements` | Inspect the movement history by product, movement type, dates, reference or actor |

No reservation or movement endpoint permits manual deletion. A release goes through the corresponding order transition.
