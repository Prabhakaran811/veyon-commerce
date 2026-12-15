# Database setup

Prisma 7 uses `server/prisma.config.ts` for its CLI connection and the PostgreSQL adapter for application queries. Keep credentials in `server/.env` or in server-side environment variables.

| Variable | Connection |
| --- | --- |
| `DATABASE_URL` | Supabase transaction pooler on port 6543 for API queries. |
| `DIRECT_URL` | Supabase direct connection on port 5432 for Prisma Migrate. Use the Supabase session pooler on port 5432 if the host lacks IPv6 access. |

Copy connection strings from the Supabase Connect panel, URL-encode password characters that have special meaning in URLs, and configure certificate-verified TLS for hosted connections. For a local PostgreSQL instance you can use the same local connection for both variables.

- `npm run db:generate -w server` generates the Prisma client with blank URLs.
- `npm run db:validate -w server` validates the Prisma configuration and schema without connecting to a database.
- After the first approved data models are added, run `npm run db:migrate -w server -- --name <migration-name>` against a dedicated development database. Prisma Migrate may need a shadow database. Configure a dedicated `shadowDatabaseUrl` in Prisma config if the development role cannot create one.
- Review generated SQL before applying committed migrations using `npm run db:deploy -w server` in an authorized environment.

The committed auth migrations add the authentication tables and restrict access to the backend database role. Run `npm run db:deploy -w server` on an authorized development database to enable live accounts. With blank URLs the API responds 200 to liveness and 503 to readiness. See [Authentication](AUTHENTICATION.md) for disposable database test setup.

[Supabase Prisma connection guide](https://supabase.com/docs/guides/database/prisma)
