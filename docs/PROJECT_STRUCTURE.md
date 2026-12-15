# Project structure

```text
VEYON-COMMERCE/
├── client/
│   ├── components.json
│   └── src/
│       ├── app/
│       │   ├── (storefront)/      Home, products, categories and brands
│       │   ├── (auth)/            Login and register
│       │   ├── (account)/         Account
│       │   └── (admin)/           Admin dashboard
│       ├── components/           Store shell, providers, states and UI primitives
│       ├── config/               Browser environment schema
│       ├── features/             Auth placeholders, catalogue and backend status
│       ├── hooks/                Query hooks
│       ├── lib/                  UI helpers
│       ├── services/             Centralized API client
│       ├── stores/               Shared client-state guidance
│       └── types/                API response types
├── server/
│   ├── prisma/                   Provider and migration structure
│   ├── prisma.config.ts
│   ├── src/
│   │   ├── app.ts                Express app factory
│   │   ├── server.ts             HTTP listener and shutdown
│   │   ├── config/               Environment, database and OpenAPI
│   │   ├── middleware/           Errors and validation
│   │   ├── modules/status/       Liveness and readiness
│   │   ├── routes/               Versioned route composition
│   │   ├── types/                API response types
│   │   └── utils/                Responses and structured logging
│   └── test/                     API integration tests
├── docs/
├── reference/
├── package.json
└── README.md
```
