# VEYON Commerce

Industrial commerce foundation for VEYON Automation & IIoT. The npm workspace contains a Next.js storefront and a modular Express API.

## Local setup

1. Use Node.js 22.12+ (22.x) or 24.x. The lockfile was generated with npm 11.8.0.
2. Run `npm run setup` from the repository root.
3. Copy `client/.env.example` to `client/.env.local` and `server/.env.example` to `server/.env`. The default frontend and API URLs work locally. Database variables may be blank.
4. Run `npm run dev` and open http://localhost:3000. The backend generates the Prisma client on startup. Rerun `npm run db:generate -w server` after editing the schema. The homepage's development status panel probes http://localhost:5000/api/v1/health.
5. Open http://localhost:5000/api/v1/docs/ for Swagger UI. The readiness probe returns 503 until PostgreSQL is reachable.

| Command | Purpose |
| --- | --- |
| `npm run setup` | Install from the npm lockfile |
| `npm run dev` | Watch both apps |
| `npm run dev:client` | Watch Next.js on port 3000 |
| `npm run dev:server` | Watch Express on port 5000 |
| `npm run lint` | Lint both apps |
| `npm run typecheck` | Generate framework types and check both apps |
| `npm test` | Run backend integration tests |
| `npm run build` | Build both apps |
| `npm run start -w client` | Start the built Next.js app |
| `npm run start -w server` | Start the compiled API |

Customer sign-in, registration, email verification and password recovery use the authentication API. Apply the authentication migration and configure the providers before testing email or Google flows. The storefront catalogue pages show empty states.

- [Architecture](docs/ARCHITECTURE.md)
- [Authentication](docs/AUTHENTICATION.md)
- [Google OAuth setup](docs/GOOGLE_OAUTH_SETUP.md)
- [Development plan](docs/DEVELOPMENT_PLAN.md)
- [Database setup](docs/DATABASE_SETUP.md)
- [Category and subcategory management](docs/CATEGORY_MANAGEMENT.md)
- [Brand management and Shop by Brand](docs/BRAND_MANAGEMENT.md)
- [Product management and discovery](docs/PRODUCT_MANAGEMENT.md)
- [Shopping cart and wishlist](docs/SHOPPING.md)
- [Customer addresses and business billing](docs/CUSTOMER_ADDRESSES_BILLING.md)
- [Checkout and order review](docs/CHECKOUT.md)
- [Order management](docs/ORDER_MANAGEMENT.md)
- [Inventory management](docs/INVENTORY_MANAGEMENT.md)
- [API conventions](docs/API_CONVENTIONS.md)
- [Project structure](docs/PROJECT_STRUCTURE.md)
