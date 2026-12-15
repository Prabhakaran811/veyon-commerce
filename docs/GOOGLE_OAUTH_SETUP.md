# Google OAuth setup

1. In Google Cloud Console, select a project and open **Google Auth Platform**. Configure **Branding** with the VEYON name, support address and authorized production domain. Supply the public homepage and approved privacy policy and terms links for the production app.
2. Set the **Audience**. For external testing, add the Google accounts that should be able to sign in as test users. Complete Google's applicable verification steps before publishing to production.
3. Under **Clients**, create an OAuth client for a **Web application**. Add `http://localhost:5000/api/v1/auth/google/callback` as the authorized redirect URI for local development. Register the exact HTTPS callback for production in the corresponding Google client. The flow starts on the Express API and uses server-side authorization code exchange.
4. Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_CALLBACK_URL` in `server/.env`. Restart Express. Keep the client secret on the server. Use the same public hostname as `CLIENT_URL` so the browser can return the same host-only cookies.
5. Configure only `openid`, `email` and `profile` under Data Access as applicable. Confirm **Continue with Google** is enabled on both sign-in and registration pages.

Express uses a signed, HTTP-only, ten-minute OAuth attempt cookie with state, S256 PKCE and nonce. It exchanges the code, uses Google's library to check the ID-token signature, issuer, audience and expiry, and verifies the nonce and verified email claim. The stable Google subject is scoped to the Google provider in the database. The application stores the external identifier and profile fields and discards Google OAuth tokens after identity verification.

For a live check, use a test Google account with a verified email. Choose it from Google's account selection page, verify My Account opens, sign out and sign in again. Then test an existing verified password account with the same address. The public flow directs that customer to sign in with their password and link Google from My Account. Try an unrelated Google address during linking and confirm it is rejected. Google authentication is unavailable until the credentials and database are configured.

[Google Auth Platform setup](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid) · [OpenID Connect server flow](https://developers.google.com/identity/openid-connect/openid-connect) · [Sign-in branding](https://developers.google.com/identity/branding-guidelines)
