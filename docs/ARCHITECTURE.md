# Architecture

VEYON Commerce uses a modular monolith. The Next.js App Router renders the storefront, authentication screens, customer account, and administration within one frontend. Express exposes the versioned REST API and owns future business rules and authorization. PostgreSQL is accessed through Prisma with the PostgreSQL driver adapter.

The frontend uses a TanStack Query provider and a centralized browser API client. It validates the health response with Zod and checks liveness during development. Authentication layouts and protected route layouts are separate. Account and admin layouts check the Express session endpoint for server-rendered route access. Express verifies current account status, session state and role for protected API requests.

Express app creation is independent of starting the HTTP listener. Request IDs correlate response envelopes and structured logs. The API validates request parameters with Zod, sets security headers, limits requests per IP and allows credentialed CORS from the configured frontend origin. The rate limiter uses process memory. Any future reverse proxy configuration must account for which proxy hops the server trusts before forwarding client IPs.

Readiness verifies connectivity with a bounded PostgreSQL query. Liveness belongs to the HTTP process and remains independent of database availability.
