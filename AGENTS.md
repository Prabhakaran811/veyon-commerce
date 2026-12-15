# VEYON Commerce — Project Development Instructions

## 1. Project Overview

Project Name: VEYON Commerce

Company: VEYON Automation & IIoT

Application Type: Industrial B2B and B2C E-Commerce Platform

Build a production-ready industrial product selling platform for automation, electrical, instrumentation and IIoT products.

This is a new application built from scratch. Existing application screenshots inside the reference directory are provided only for design and functional reference.

## 2. Architecture

Maintain a modular monolith architecture with two applications:

- client: Next.js frontend.
- server: Node.js and Express backend.

The customer storefront and administrator dashboard must exist within the same Next.js frontend.

Do not create a separate admin frontend.

Use protected routes and backend role-based authorization for administrative functionality.

## 3. Technology Stack

Frontend:

- Next.js App Router
- TypeScript
- Tailwind CSS
- shadcn/ui
- Lucide icons
- TanStack Query
- Zustand where necessary
- React Hook Form
- Zod

Backend:

- Node.js
- Express
- TypeScript
- PostgreSQL
- Prisma ORM
- Zod validation
- JWT authentication
- Refresh token rotation
- Argon2id password hashing
- Swagger/OpenAPI
- Structured logging

External Services:

- Supabase PostgreSQL
- Supabase Storage
- Razorpay
- Zoho SMTP

Deployment:

- AWS EC2
- Nginx
- PM2
- Cloudflare

## 4. User Roles

- SUPER_ADMIN
- ADMIN
- CUSTOMER
- BUSINESS_CUSTOMER

The super admin must have complete application management access.

Public registration must never allow administrator role assignment.

Additional staff permissions must be extensible in the future.

## 5. Customer Modules

- Homepage
- All Products
- Categories and Subcategories
- Shop by Brand
- Product Details
- MPN and SKU Search
- Parametric Filters
- Product Comparison
- Wishlist
- Shopping Cart
- Checkout
- Customer Registration and Login
- Customer Profile
- Address Management
- Order History
- Order Tracking
- Invoice Downloads
- Bulk Orders
- BOM Upload
- Request for Quotation
- Engineering Support
- Returns and Warranty

## 6. Administration Modules

- Management Dashboard
- Brand Master
- Category Master
- Subcategory Management
- Technical Specification Master
- Unit of Measurement
- GST and HSN Master
- Product Management
- Inventory Management
- Supplier Management
- Warehouse Management
- Customer Management
- Order Management
- Quotation Management
- Payment and Refund Management
- Shipping Management
- Offers and Discounts
- Reports
- User and Permission Management
- Audit Logs
- Application Settings

## 7. Business Rules

- All products, brands, categories, prices and inventory must be database-driven.
- Never hardcode catalogue data in frontend components.
- Categories must support hierarchical relationships.
- Product specifications must be configurable by category.
- Product SKU must be unique.
- Manufacturer part number must be validated within the appropriate manufacturer scope.
- Product images and datasheets must use object storage.
- Support ready-stock, procurement-on-demand and quotation-only products.
- Monetary values must use precise decimal representations.
- Preserve historical order information through transaction snapshots.
- Referenced master records must be archived instead of permanently deleted.
- Only verified manufacturer authorizations may display authorized distributor badges.
- Product counts must be calculated from actual published catalogue records.
- Administrative changes must be reflected in the customer storefront.

## 8. Security Standards

- Enforce authorization at backend API level.
- Use secure HTTP-only authentication cookies.
- Implement CSRF protection where applicable.
- Implement refresh token rotation and revocation.
- Hash passwords using Argon2id.
- Validate and sanitize all incoming requests.
- Implement rate limiting and secure HTTP headers.
- Validate file types and upload sizes.
- Never expose database credentials, storage secrets or payment secrets.
- Never trust frontend pricing, tax, stock or payment calculations.
- Maintain administrative audit logs.
- Use database transactions for critical operations.

## 9. UI Design Standards

Create a professional, modern industrial e-commerce interface.

Use the existing application screenshots as a reference for:

- Three-level header navigation.
- MPN and SKU search.
- Category hierarchy.
- Brand catalogue.
- Product cards.
- Parametric filters.
- Bulk ordering and quotation navigation.
- Product comparison and shopping cart.

Maintain a consistent design system.

Use dark navy, white, light grey and VEYON brand accent colors.

Support desktop, tablet and mobile layouts.

Include loading, empty, error and success states.

Do not use misleading product images, fake reviews, unverified stock availability or fabricated manufacturer authorizations.

## 10. Development Standards

- Use strict TypeScript.
- Follow separation of concerns.
- Organize backend code by business modules.
- Use reusable frontend components.
- Avoid unnecessary dependencies.
- Avoid duplicated business logic.
- Use centralized error handling.
- Maintain consistent API response structures.
- Use environment variable validation.
- Maintain database migrations.
- Maintain development seed scripts.
- Write meaningful unit and integration tests.

## 11. Development Workflow

For every assigned task:

1. Read AGENTS.md.
2. Inspect the existing project structure.
3. Identify affected files and modules.
4. Prepare an implementation plan.
5. Implement only the assigned scope.
6. Add necessary tests.
7. Run linting, type checking, tests and builds.
8. Update relevant documentation.
9. Report completed work, changed files, test results, limitations and pending tasks.

Do not implement future-phase features without approval.

Do not execute destructive database operations.

Do not deploy to production without explicit approval.

Do not claim that functionality is complete unless it has been implemented and verified.