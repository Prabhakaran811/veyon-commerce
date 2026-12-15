# Shopping cart and wishlist

The storefront has [Shopping Cart](http://localhost:3000/cart), [My Wishlist](http://localhost:3000/wishlist) and [Saved for Later](http://localhost:3000/cart#saved-for-later). The header cart opens a mini-cart and links to the full cart. Customers can also reach these lists from My Account.

## Local setup

From the workspace root:

```powershell
npm run db:deploy -w server
npm run db:generate -w server
npm run dev:server
```

In a second terminal run `npm run dev:client`. Keep the existing server PostgreSQL settings and client API URL. Shopping does not need any additional environment variables. Google account synchronization uses the existing OAuth setup.

The migrations `20261212000600_shopping_lists` and `20261212000700_cart_addition_metrics` add tables and constraints without modifying existing catalog or authentication rows. `ShoppingItem` uses a compound customer, product and list key. This represents one active cart, one saved list and one wishlist per account. Cart and saved items use independent list types. Published products can be archived, and product references use a foreign key. `ShoppingMerge` records a durable token and its notices. `CartAddition` records aggregate additions per product from authenticated shopping events. Public database API roles receive no access to these tables.

## API

All paths are relative to `/api/v1`. Authenticated endpoints use the existing access cookie. Mutations check the configured storefront origin and `X-VEYON-CSRF: 1`. Each item identifier is the catalog product UUID within the authenticated account's list. A batch update is atomic.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/cart` | All account shopping lists, counts and selected totals |
| GET | `/cart/summary` | Pricing and GST for selected eligible items |
| POST | `/cart/validate` | Validate guest entries and optionally apply one guest action |
| POST | `/cart/actions` | Apply an authenticated shopping action against the expected signed-in account |
| POST | `/cart/items` | Add a product with an optional quantity |
| PATCH, DELETE | `/cart/items/:itemId` | Set quantity or remove an active cart product |
| DELETE | `/cart/items` | Remove multiple cart products using `productIds` |
| PATCH | `/cart/selection` | Update `selected` for `productIds` |
| POST | `/cart/items/:itemId/save-for-later` | Move active item to saved list |
| POST | `/cart/items/:itemId/move-to-cart` | Restore saved item |
| POST | `/cart/items/:itemId/move-to-wishlist` | Move cart item to wishlist |
| GET | `/wishlist` | Paginated wishlist using `page` and `limit` |
| GET | `/wishlist/summary` | Wishlist item count |
| POST | `/wishlist/items` | Save a product |
| DELETE | `/wishlist/items/:itemId` | Remove a wishlist product |
| DELETE | `/wishlist/items` | Remove multiple wishlist products using `productIds` |
| POST | `/wishlist/items/:itemId/add-to-cart` | Add product and retain wishlist entry |
| POST | `/wishlist/items/:itemId/move-to-cart` | Move only if cart add succeeds |
| POST | `/cart/merge`, `/wishlist/merge` | Merge guest entries using a stable UUID `token` |
| GET | `/admin/shopping/metrics` | Super Admin aggregate activity and estimated current cart value |

Guest entry fields are `productId`, `list`, `quantity`, `selected`, `addedAt`, and optionally `lastPrice`. List values are `CART`, `SAVED` and `WISHLIST`. Price, stock and catalog presentation are always reloaded from the server. `lastPrice` only signals a difference in the current price. The guest and account action types are `add`, `quantity`, `select`, `remove`, `transfer` and `acknowledge`. Guest validation is public, rate-limited and stateless. Each list supports up to 100 products.

## State and pricing

Guest entries and merge receipts awaiting a response are persisted with Zustand. TanStack Query loads the customer state and refreshes it on mount, focus and an interval. Mutations update the shared query state and both header badges from the successful response. Account data uses account-keyed caching and is removed from the cache when the session changes. Cart mutations serialize per customer in PostgreSQL. Duplicate merge tokens return the current state and the original notices. The client clears the guest lists only after the account merge succeeds. This works on either email or Google sign-in. Merges cap and align quantities and retain unavailable cart entries under Saved for Later when the product reference still exists and the saved list has room.

The existing product pricing service determines the active offer and calculates gross price and per-unit GST. Selected eligible quantities drive the cart summary. Per-unit values are multiplied using Decimal arithmetic, with GST grouped by rate and deducted once to display the subtotal before GST. Delivery is calculated by a future checkout module. Estimated cart value on the admin dashboard represents potential purchases and has no revenue treatment. The most-added ranking starts counting after the metrics migration.

Quote-only products can be added to a wishlist. To verify purchasing with the current catalog, use one valid priced, published product with a known availability and quantity policy. The selected eligible products can proceed to [checkout review](CHECKOUT.md). Shopping changes do not reserve inventory.

## Tests

Run `npm test` from the workspace root. Supply `AUTH_TEST_DATABASE_URL` pointing to a migrated, disposable PostgreSQL database named `veyon_auth_test` on localhost to include database integration tests. The integration suite exercises account isolation, concurrent cart mutations, merge replay, wishlist uniqueness and saved-for-later restoration. Unit tests cover Decimal pricing, GST, expired offers, changed prices, quantity rules and catalog availability.
