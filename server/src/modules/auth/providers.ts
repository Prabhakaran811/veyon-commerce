import { OAuth2Client, CodeChallengeMethod } from "google-auth-library";
import nodemailer from "nodemailer";
import { z } from "zod";
import { authConfig } from "./config";
import { equalSecret, sha256 } from "./crypto";
import { email } from "./schemas";

const googleClaims = z.object({
  sub: z.string().min(1).max(255),
  iss: z.enum(["accounts.google.com", "https://accounts.google.com"]),
  exp: z.number().int().positive(),
  email,
  email_verified: z.literal(true),
  name: z.string().trim().max(120).optional(),
  picture: z.url({ protocol: /^https$/ }).max(2048).optional().catch(undefined),
  nonce: z.string(),
});

export interface GoogleIdentity {
  subject: string;
  email: string;
  name?: string;
  picture?: string;
}

export interface GoogleProvider {
  authorize(state: string, verifier: string, nonce: string): string;
  exchange(code: string, verifier: string, nonce: string): Promise<GoogleIdentity>;
}

export function createGoogleProvider(config = authConfig.google): GoogleProvider | undefined {
  if (!config) return undefined;
  const client = new OAuth2Client({
    clientId: config.clientId, clientSecret: config.clientSecret, redirectUri: config.callback,
  });
  return {
    authorize: (state, verifier, nonce) => {
      const url = new URL(client.generateAuthUrl({
        scope: ["openid", "email", "profile"],
        prompt: "select_account",
        state,
        code_challenge: sha256(verifier),
        code_challenge_method: CodeChallengeMethod.S256,
      }));
      url.searchParams.set("nonce", nonce);
      return url.toString();
    },
    async exchange(code, verifier, nonce) {
      const { tokens } = await client.getToken({ code, codeVerifier: verifier });
      if (!tokens.id_token) throw new Error("Missing ID token");
      const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: config.clientId });
      const claims = googleClaims.parse(ticket.getPayload());
      if (claims.exp * 1000 <= Date.now()) throw new Error("Expired ID token");
      if (!equalSecret(claims.nonce, nonce)) throw new Error("Invalid nonce");
      return { subject: claims.sub, email: claims.email, name: claims.name, picture: claims.picture };
    },
  };
}

export type AuthMailer = (email: string, kind: "EMAIL_VERIFICATION" | "PASSWORD_RESET", token: string) => Promise<void>;

export function createMailer(): AuthMailer | undefined {
  const config = authConfig.smtp;
  if (!config) return undefined;
  const transport = nodemailer.createTransport({
    host: config.host, port: config.port, secure: config.port === 465, requireTLS: config.port === 587,
    auth: { user: config.user, pass: config.password },
    connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 8000,
  });
  return async (email, kind, token) => {
    const verify = kind === "EMAIL_VERIFICATION";
    const subject = verify ? "Verify your VEYON Commerce email" : "Reset your VEYON Commerce password";
    const link = new URL(verify ? "/verify-email" : "/reset-password", authConfig.origin);
    link.hash = new URLSearchParams({ token }).toString();
    await transport.sendMail({
      from: { name: "VEYON Commerce", address: config.from },
      to: email,
      subject,
      text: subject + "\n\n" + link.href + "\n\nIf you did not request this, you can ignore this email.",
    });
  };
}
