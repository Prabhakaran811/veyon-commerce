import { generateKeyPairSync } from "node:crypto";
import { OAuth2Client, type GetTokenOptions } from "google-auth-library";
import jwt from "jsonwebtoken";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sha256 } from "../src/modules/auth/crypto";
import { createGoogleProvider } from "../src/modules/auth/providers";

const config = {
  clientId: "test.apps.googleusercontent.com",
  clientSecret: "test-placeholder",
  callback: "http://localhost:5000/api/v1/auth/google/callback",
};
const fixture = generateKeyPairSync("rsa", { modulusLength: 2048 });
const provider = createGoogleProvider(config)!;
const claims = {
  sub: "test-subject", iss: "https://accounts.google.com", aud: config.clientId,
  email: "Verified@Example.test", email_verified: true, nonce: "expected-nonce",
};
function exchangeWith(overrides: object = {}, privateKey = fixture.privateKey, expiresIn = 300) {
  const token = jwt.sign({ ...claims, ...overrides }, privateKey, { algorithm: "RS256", keyid: "test", expiresIn });
  const tokenEndpoint: {
    getToken(options: GetTokenOptions): Promise<{ tokens: { id_token?: string | null }; res: unknown }>;
  } = OAuth2Client.prototype;
  const request = vi.spyOn(tokenEndpoint, "getToken").mockResolvedValue({ tokens: { id_token: token }, res: null });
  vi.spyOn(OAuth2Client.prototype, "getFederatedSignonCertsAsync").mockResolvedValue({
    certs: { test: fixture.publicKey.export({ format: "pem", type: "spki" }).toString() },
    format: "PEM" as Awaited<ReturnType<OAuth2Client["getFederatedSignonCertsAsync"]>>["format"],
  });
  return request;
}
afterEach(() => vi.restoreAllMocks());

describe("Google OpenID Connect provider", () => {
  it("requests only profile scopes with S256 PKCE, state, nonce and account selection", () => {
    const url = new URL(provider.authorize("state", "verifier", "nonce"));
    expect(url.origin).toBe("https://accounts.google.com");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      scope: "openid email profile", response_type: "code", prompt: "select_account",
      state: "state", nonce: "nonce", code_challenge: sha256("verifier"), code_challenge_method: "S256",
      redirect_uri: config.callback,
    });
  });

  it("verifies a signed identity and sends the PKCE verifier to the token endpoint", async () => {
    const exchange = exchangeWith();
    await expect(provider.exchange("authorization-code", "pkce", claims.nonce)).resolves.toMatchObject({
      subject: claims.sub, email: "verified@example.test",
    });
    expect(exchange).toHaveBeenCalledWith({ code: "authorization-code", codeVerifier: "pkce" });
  });

  it.each([
    ["nonce", { nonce: "other" }],
    ["issuer", { iss: "https://other.example" }],
    ["audience", { aud: "other-app" }],
    ["email verification", { email_verified: false }],
  ] as const)("rejects incorrect %s", async (_field, overrides) => {
    exchangeWith(overrides);
    await expect(provider.exchange("code", "verifier", claims.nonce)).rejects.toThrow();
  });

  it("rejects expired and incorrectly signed ID tokens", async () => {
    exchangeWith({}, fixture.privateKey, -1);
    await expect(provider.exchange("code", "verifier", claims.nonce)).rejects.toThrow();
    vi.restoreAllMocks();
    exchangeWith({}, generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey);
    await expect(provider.exchange("code", "verifier", claims.nonce)).rejects.toThrow();
  });
});
