# GST invoices

## Local setup

1. Confirm the database target is your development environment. Apply the invoice migration with `npm run db:deploy -w server` and generate Prisma with `npm run db:generate -w server`.
2. In the same Supabase project configured on the backend, create a **private** Storage bucket named `invoices`. Allow `application/pdf`. The server verifies that the bucket is private before uploads and downloads. It uses `SUPABASE_URL` and `SUPABASE_STORAGE_KEY` from `server/.env`. Set `SUPABASE_INVOICE_BUCKET` only if using a different private bucket name.
3. Start the storefront and API with `npm run dev` from the project root.
4. Configure the seller in **Commerce Settings** and choose their actual registration status in **Invoice Settings** in the admin sidebar. For registered sellers, record the verified GSTIN, authorized signatory, and the reviewed e-invoice applicability. GSTIN format validation checks the checksum and state code. Verify the registration and applicable requirements with the appropriate business records.
5. Check catalog GST values before placing a test order. Issuance uses the accepted order’s saved product, seller, billing and address data. A missing HSN stays blank on the invoice. Orders with missing historical tax details require manual review.

## Issue, dispatch, and download

Confirm and pack the COD order. In the order’s **Invoice** section, preview the buyer, place of supply, item HSN values and totals. Selecting **Issue invoice** creates one immutable document, using the India financial year and a serial such as `VEY/26-27/000001`. Preview does not allocate a number. Concurrent requests for the same order return its existing invoice.

The invoice is independent of COD payment verification. With **When dispatch is recorded** selected, recording dispatch prepares the invoice automatically. Whether issued manually or automatically, the PDF must be stored before dispatch or pickup handover when invoice settings are active, and in production. If storage fails, the issued number remains assigned. Use **Retry PDF storage** from the invoice details and then retry dispatch.

Super Admins can view invoices, correction requests, and GST summaries at `/admin/invoices`. Customers can download their own issued PDFs from **My Invoices** or the relevant **Order Details** page. PDFs are served through authenticated API routes, and the file checksum is verified on download.

## Tax treatment and document selection

The invoice validates saved checkout amounts and tax components using the existing GST calculation. Same-state supplies have CGST and SGST or UTGST, and interstate supplies have IGST. A regular seller's taxable supply is classified as B2B when the saved buyer has a valid GSTIN, otherwise as B2C. Commercial invoices, composition bills of supply, and reviewed exempt bills are restricted to eligible transactions with zero GST. Billing or delivery conflicts, mixed taxable and zero-rate goods, unsupported fees, and cases requiring e-invoicing are routed to review.

The database stores the invoice header, exact INR totals and immutable seller, buyer, line and charge snapshots. Number allocation and the first audit event commit together. PDF status and storage are separate. The database blocks edits to financial snapshots and stored PDF references, and correction requests append activity for review.

## API

| Paths under `/api/v1` | Purpose |
| --- | --- |
| `GET/PATCH /admin/settings/invoice` | Read and save versioned settings |
| `POST /admin/orders/:orderNumber/invoice/preview` and `/issue` | Review and issue the packed order's invoice |
| `GET /admin/invoices`, `/summary`, `/export` | Filter the register, see totals, export CSV or XLSX |
| `GET /admin/invoices/reports/:report` | GST-rate, HSN, and state summaries. Add `format=csv` or `format=xlsx` to export |
| `GET /admin/invoices/:id`, `/history`, `/pdf` | Review the invoice, audit trail, and private PDF |
| `POST /admin/invoices/:id/retry-pdf`, `/correction-request` | Retry document storage or record a correction request |
| `GET /account/invoices`, `GET /orders/:orderNumber/invoice` and `/pdf` | Owner-scoped invoice history, metadata and download |

## Remaining scope

The current workflow uses immutable JSON for line and charge snapshots and computes reports from those snapshots. It uses a fixed financial-year serial format with a configurable prefix and starting number. The PDF uses the seller’s business name and printed signatory. Company logos, embedded signature images, cryptographic signatures, and Tamil font rendering require further work. Cancellation, credit and debit note issuance, and government filing are outside this implementation. Existing dispatched orders need manual review for historical documents. The GST summaries are internal sales reports.
