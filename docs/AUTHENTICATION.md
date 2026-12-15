# Authentication

The Next.js storefront and administration routes share one authentication system. Express owns authentication, sessions and role checks. PostgreSQL stores users, external identity links, refresh sessions, spent refresh-token hashes and single-use email-token hashes.

## Local configuration

1. Copy the example environment files as described in the README. Keep `NEXT_PUBLIC_API_URL=http://localhost:5000/api/v1` and `CLIENT_URL=http://localhost:3000` for local development. Use the same hostname in both URLs for host-only cookies.
2. Set `DATABASE_URL` to the application connection and `DIRECT_URL` to the migration connection. See [Database setup](DATABASE_SETUP.md).
3. Set `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` independently. Generate each with `node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"`. Development can use process-local random secrets. Sessions then cease to be usable on process restart. Production requires both configured secrets.
4. Apply the committed migrations with `npm run db:deploy -w server` against the intended development database. Use the backend table-owner role for the pooled and migration URLs. The auth tables enable row-level security and revoke direct access from Supabase API roles when present. Run `npm run db:generate -w server` to regenerate Prisma after schema changes.
5. Configure Zoho SMTP and optionally Google, then run `npm run dev`. The API remains available for health checks with no database settings.

## Zoho SMTP

Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` and `SMTP_FROM`. Use the Zoho SMTP host shown for the mailbox and data center. Port 465 uses implicit TLS. Port 587 requires STARTTLS. Use the complete mailbox username, its app password where required, and the mailbox address or an authorized alias as the sender. [Zoho SMTP configuration](https://www.zoho.com/mail/help/zoho-smtp.html)

Registration, verification resend and password recovery require SMTP configuration. Accepted email requests return a generic response to avoid disclosing account existence. A 202 means the request was accepted, and email delivery must be checked in the inbox. SMTP exceptions are logged without tokens or credentials. Verification links expire after 24 hours and reset links expire after 30 minutes. Both links require an explicit form action and carry their token in the URL fragment.

## Sessions and roles

- Password registration normalizes email, requires a 12-character minimum password and both policy acknowledgements, records acceptance time and assigns `CUSTOMER`. Registration and duplicates return the same accepted response. Disabled or suspended users cannot sign in or use existing sessions.
- Passwords use Argon2id. Password login requires verified email, uses generic invalid-credential responses, and is rate limited. Password reset atomically consumes its token and revokes existing sessions.
- The access JWT is valid for up to 15 minutes by default. Remember Me persists cookies for up to the configured refresh lifetime, which defaults to seven days. The regular session uses browser-session cookies and a server-side lifetime of up to 24 hours. Refresh rotates an opaque token and keeps the session's original expiry. Reuse of a spent token revokes the session.
- Production cookies are host-only, HTTP-only, Secure, SameSite=Lax and use the `__Host-` prefix. Each authenticated API request checks the current user status and session revocation. Each auth POST requires the storefront's exact Origin and `X-VEYON-CSRF: 1`.
- Both customer roles can use My Account. Only `ADMIN` and `SUPER_ADMIN` have access to `/admin/dashboard` and `/api/v1/admin/session`. Staff sign in with email and password. A Google session becomes ineligible when its user is promoted to staff. Assign or change staff roles through a trusted administrative process. Authentication logs record successful sign-in with the user ID and role where applicable.
- Account linking starts from My Account. The customer confirms the current password, the callback checks the same live session, and Google must provide the same verified email. A matching email on the public Google flow prompts the user to sign in and link first.

## Production configuration

Use HTTPS and serve the UI and public API under the same public hostname. Route `/api/v1` to Express and the storefront routes to Next.js. Set `CLIENT_URL`, `NEXT_PUBLIC_API_URL` and `GOOGLE_CALLBACK_URL` to the corresponding public HTTPS values. Preserve incoming cookies and the browser Origin header. Set `NODE_ENV=production` at runtime. Store server secrets in your deployment secret store. Review and publish the final VEYON terms and privacy policy before public registration.

The rate limiters use in-memory per-IP counters. When deploying behind a proxy, configure trusted proxy handling for the actual ingress and use shared counters if running multiple API instances. Schedule retention for expired auth artifacts as part of production operations.

## Manual verification

1. Register a customer, inspect the verification email and confirm the address. Attempt login before and after verification. Try duplicate registration and an incorrect password.
2. Reload the storefront and My Account after a successful login. Verify the account menu and sign-out. Check customer access to `/admin/dashboard` and `/api/v1/admin/session`.
3. Request a reset, open the email link, change the password and confirm the link and old session are rejected. Sign in with the new password.
4. Follow the [Google setup and manual checks](GOOGLE_OAUTH_SETUP.md).

For full automated coverage, create a disposable local PostgreSQL database named `veyon_auth_test`. Set `DIRECT_URL` explicitly to that database before running `npm run db:deploy -w server`. Set `AUTH_TEST_DATABASE_URL` to the same connection string, then run `npm test`. The database suite accepts only a loopback host and this database name. Its fixtures have unique identities and Google and SMTP are mocked. Without `AUTH_TEST_DATABASE_URL`, the PostgreSQL integration tests are skipped.
