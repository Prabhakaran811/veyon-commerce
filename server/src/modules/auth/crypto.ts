import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { Algorithm, hash, verify } from "@node-rs/argon2";
import jwt from "jsonwebtoken";
import { authConfig } from "./config";

const options = { algorithm: Algorithm.Argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 };
export const hashPassword = (password: string) => hash(password, options);
let dummyHash: Promise<string> | undefined;
export async function verifyPassword(password: string, hash?: string | null) {
  const candidate = hash ?? await (dummyHash ??= hashPassword(randomToken()));
  const matches = await verify(candidate, password);
  return Boolean(hash && matches);
}
export const randomToken = () => randomBytes(32).toString("base64url");
export const sha256 = (value: string) => createHash("sha256").update(value).digest("base64url");
export const refreshHash = (value: string) =>
  createHmac("sha256", authConfig.refreshSecret).update(value).digest("base64url");
export function equalSecret(first: string, second: string) {
  return timingSafeEqual(Buffer.from(sha256(first)), Buffer.from(sha256(second)));
}

export function signToken(audience: string, claims: object, expiresIn: number) {
  return jwt.sign(claims, authConfig.accessSecret, {
    algorithm: "HS256", issuer: "veyon-commerce", audience, expiresIn,
  });
}

export function readToken(audience: string, token: unknown) {
  if (typeof token !== "string" || token.length > 4000) return undefined;
  try {
    return jwt.verify(token, authConfig.accessSecret, { algorithms: ["HS256"], issuer: "veyon-commerce", audience });
  } catch {
    return undefined;
  }
}
