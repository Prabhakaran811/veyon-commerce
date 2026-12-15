import { randomUUID } from "node:crypto";
import { z } from "zod";
import { ApiError } from "../../utils/response";

const settings = z.object({
  SUPABASE_URL: z.url({ protocol: /^https$/ }),
  SUPABASE_STORAGE_KEY: z.string().min(1),
}).safeParse(process.env);

export const maxImageBytes = 2 * 1024 * 1024;
export const imageMimeTypes = ["image/png", "image/jpeg", "image/webp"] as const;

export function validateImage(body: unknown, mime: string | undefined, limit = maxImageBytes) {
  if (!Buffer.isBuffer(body) || body.length < 16 || body.length > limit) {
    throw new ApiError(400, "INVALID_IMAGE", "Choose a PNG, JPEG, or WebP image within the upload size limit");
  }
  const png = mime === "image/png" && body.subarray(0, 8).toString("hex") === "89504e470d0a1a0a";
  const jpeg = mime === "image/jpeg" && body.subarray(0, 3).toString("hex") === "ffd8ff" && body.subarray(-2).toString("hex") === "ffd9";
  const webp = mime === "image/webp" && body.toString("ascii", 0, 4) === "RIFF" &&
    body.toString("ascii", 8, 12) === "WEBP" && body.readUInt32LE(4) + 8 === body.length;
  if (!png && !jpeg && !webp) throw new ApiError(415, "INVALID_IMAGE", "Image content does not match its supported file type");
  return { ext: png ? ".png" : jpeg ? ".jpg" : ".webp", bytes: new Uint8Array(body) };
}

export function createImageStorage(bucketKey: string, defaultBucket: string) {
  const bucket = z.string().regex(/^[a-zA-Z0-9_-]+$/).default(defaultBucket).safeParse(process.env[bucketKey] || undefined);
  const config = settings.success && bucket.success ? { ...settings.data, bucket: bucket.data } : undefined;
  const url = (path: string | null) => path && config
    ? new URL("/storage/v1/object/public/" + config.bucket + "/" + path, config.SUPABASE_URL).href : null;

  async function request(method: string, suffix: string, type?: string, body?: BodyInit, endpoint = "object") {
    if (!config) return;
    const headers: Record<string, string> = { apikey: config.SUPABASE_STORAGE_KEY };
    if (type) headers["Content-Type"] = type;
    if (!config.SUPABASE_STORAGE_KEY.startsWith("sb_secret_")) headers.Authorization = "Bearer " + config.SUPABASE_STORAGE_KEY;
    return fetch(new URL("/storage/v1/" + endpoint + "/" + config.bucket + suffix, config.SUPABASE_URL), {
      method, headers, body, redirect: "error", signal: AbortSignal.timeout(8000),
    }).catch(() => undefined);
  }

  async function uploadBytes(path: string, content: Uint8Array<ArrayBuffer>, type: string) {
    if (!config) throw new ApiError(503, "STORAGE_UNAVAILABLE", "File storage is unavailable");
    const response = await request("POST", "/" + path, type, content);
    if (!response?.ok) throw new ApiError(502, "UPLOAD_FAILED", "Storage rejected the upload. Check the bucket and server configuration.");
  }
  return {
    available: Boolean(config), url,
    uploadBytes,
    read: (path: string) => request("GET", "/" + path, undefined, undefined, "object/authenticated"),
    async isPrivate() {
      const response = await request("GET", "", undefined, undefined, "bucket");
      if (!response?.ok) return false;
      const metadata = z.object({ public: z.literal(false) }).safeParse(await response.json().catch(() => undefined));
      return metadata.success;
    },
    async upload(body: unknown, mime: string | undefined, prefix: string) {
      if (!config) throw new ApiError(503, "STORAGE_UNAVAILABLE", "Image storage is unavailable");
      const { ext, bytes } = validateImage(body, mime);
      const path = prefix + "/" + randomUUID() + ext;
      await uploadBytes(path, bytes, mime!);
      return { imagePath: path, imageUrl: url(path) };
    },
    async remove(prefixes: string[]) {
      return Boolean((await request("DELETE", "", "application/json", JSON.stringify({ prefixes })))?.ok);
    },
  };
}

const categoryStorage = createImageStorage("SUPABASE_CATEGORY_BUCKET", "category-images");
export const storageAvailable = categoryStorage.available;
export const imageUrl = categoryStorage.url;
export const uploadImage = (body: unknown, mime: string | undefined) => categoryStorage.upload(body, mime, "taxonomy");
