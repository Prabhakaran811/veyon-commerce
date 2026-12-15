# Customer addresses and business billing

Signed-in customers can open [Your Addresses](http://localhost:3000/account/addresses) and [Business Billing Profiles](http://localhost:3000/account/billing) from My Account. Each account can save up to 50 addresses and 50 billing profiles. Existing email/password and Google sessions both work.

## Database and startup

From the workspace root:

```powershell
npm run db:deploy -w server
npm run db:generate -w server
npm run dev
```

The additive migration `20261212000800_customer_addresses_billing` adds `CustomerAddress`, `BusinessBillingProfile` and address, purchase and GST registration enums. The tables reference the existing User model. A composite foreign key confines a profile's optional saved-address reference to its own customer. Partial unique indexes enforce one default delivery address, one default billing address and one default business profile per customer. Mutations serialize on the customer row. The migration enables row-level security and removes grants from the public Supabase API roles.

The first address becomes the default delivery address. Changes to one kind of default preserve the other kind. Removing a default promotes the oldest remaining record for that kind. A profile created from a saved address stores its registered address as a validated snapshot. Editing the source address leaves that snapshot intact. Deleting the source detaches the reference and preserves the snapshot. Customers can explicitly refresh it from a saved address or enter a separate one.

No new environment variables are required. The existing PostgreSQL configuration and authentication setup apply. PIN lookup uses manual entry in this release.

## REST API

Paths below are relative to `/api/v1`. Account endpoints require the customer access cookie and receive `Cache-Control: private, no-store`. Writes require the storefront origin and `X-VEYON-CSRF: 1`. The optional `X-VEYON-Account` header catches account switches in the browser. Ownership comes from the session.

| Method | Path | Purpose |
| --- | --- | --- |
| GET / POST | `/account/addresses` | List or create addresses |
| GET / PATCH / DELETE | `/account/addresses/:id` | Read, edit or remove an owned address |
| PATCH | `/account/addresses/:id/default-delivery` | Set the delivery default |
| PATCH | `/account/addresses/:id/default-billing` | Set the billing default |
| GET / POST | `/account/billing-profiles` | List or create business profiles |
| GET / PATCH / DELETE | `/account/billing-profiles/:id` | Read, edit or remove an owned profile |
| PATCH | `/account/billing-profiles/:id/default` | Set the default profile |
| POST | `/account/billing-profiles/validate-gstin` | Check a GSTIN and optional billing state code |
| GET | `/locations/india/states` | List 36 states and union territories with state codes |

Business profile creation accepts `address: { mode: "saved", id }` or `address: { mode: "manual", details }`. Omit `address` from an edit to keep the registered snapshot. Deleting an address returns whether defaults were reassigned and how many billing profiles were detached. Detailed request schemas are available in [Swagger UI](http://localhost:5000/api/v1/docs/).

## Validation and checkout reuse

The UI and API share a Zod validation module. Indian PINs contain six digits. Indian mobile numbers normalize to `+91` and ten national digits. Customers choose a standard state code and enter city, district and locality manually. The PIN does not establish delivery eligibility.

GSTINs are normalized to uppercase and checked for 15-character structure, a domestic state code, a base-36 checksum and consistency with the profile's registered billing state. The endpoint reports `FORMAT_ONLY` with `governmentVerified: false`. Registered profiles require a GSTIN. Unregistered profiles use no GSTIN. PAN is not collected separately. A future verification integration can follow the structural validation step. [GST e-invoice validation rules](https://einvoice6.gst.gov.in/content/validation-rules/)

The reusable React Hook Form components include address and business forms, individual billing fields, saved address and business profile selectors, and the purchase type control. Individual purchases use the customer's contact and billing address without a business profile. TanStack Query keys private data by account and keeps it in memory. The forms and schema are ready to supply future checkout snapshots. Order creation, place-of-supply tax logic and invoices are outside this module.

## Tests

Run `npm test -w server`. Set `AUTH_TEST_DATABASE_URL` to a migrated, disposable database named `veyon_auth_test` on localhost to include PostgreSQL integration tests. They cover normalized address data, GSTIN checks, concurrent defaults, account isolation, foreign key enforcement, snapshot stability and sign-out persistence.
