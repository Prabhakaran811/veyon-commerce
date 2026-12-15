# Shipping and order tracking

## Admin workflow

Configure zones, PIN matches, ranges, and active shipping methods in **Admin → Commerce Settings**. Product pages use those settings to show whether the selected state and PIN have a door delivery method. The checker displays configured estimates. Checkout evaluates the order subtotal and applies delivery and COD eligibility.

Confirm and pack an order, then record dispatch or prepare customer pickup from the admin order details. Open **Admin → Orders → Shipping and tracking** to find shipped or pickup orders by shipment reference, tracking number, consignment number, or carrier. A single shipment reference is derived from the immutable order number, such as `VEY-SHP-2026-000001`. Existing dispatched orders receive a reference on read.

**Print shipping label** opens an A5 PDF for delivery shipments. It carries the recipient, return address, recorded carrier reference, package count, and current COD balance. Keep the original courier reference when booking with a logistics partner.

Use **Record tracking event** to capture pickup by the carrier, movement, arrival at a destination facility, or return movement. Enter the actual time, source, and a description for the customer. The audit record preserves the administrator, capture time, reference, and internal remarks. Use the existing delivery, failure, retry, and Return to Origin controls to advance fulfillment and inventory.

## Customer workflow

Open **My Orders → Track order** to see recorded milestones, the shipping reference, carrier information, delivery estimate, and outstanding COD amount. The tracking timeline is chronological. A historical courier update cannot roll back a delivered or returned shipment. Pickup orders show readiness and handover in place of courier movement.

## API and data

| Endpoint | Access and purpose |
| --- | --- |
| GET `/api/v1/shipping/check-serviceability?pinCode=…&stateCode=…` | Rate-limited public location check |
| GET `/api/v1/orders/:orderNumber/tracking` | Order owner only, sanitized shipment and event timeline |
| GET `/api/v1/admin/orders?shipments=1` | Super Admin shipment list |
| POST `/api/v1/admin/orders/:orderNumber/tracking-event` | Super Admin and CSRF required. Uses the order action `{key,value}` envelope |
| GET `/api/v1/admin/orders/:orderNumber/shipping-label` | Super Admin printable shipping label |

Tracking reuses the existing shipment snapshot and append-only administrative action ledger. The order row lock and action UUID protect concurrent and retried writes. Tracking updates leave the stock and COD balances untouched. This change requires no Prisma migration. Start both applications with `npm run dev`.

## Current coverage

The shipment list uses existing order filters, and dispatch records a single shipment with a package count and total weight. The rate engine continues to use checkout zone matching, flat charges, subtotal limits, and free-shipping thresholds. Carrier names and references come from manual dispatch records. A courier master, package-item mappings, dedicated PIN serviceability records, volumetric and product-specific rates, manifests, proof-of-delivery files, delay management, shipping expense records, and dedicated logistics reports remain open. The printable label uses Helvetica and was visually checked with Latin-script sample data.
