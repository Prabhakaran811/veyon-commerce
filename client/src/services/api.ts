import type { ZodType } from "zod";
import { z } from "zod";
import { env } from "@/config/env";
import type { ApiResponse } from "@/types/api";

export class ApiRequestError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) {
    super(message);
  }
}

const errorSchema = z.object({ error: z.object({ code: z.string(), message: z.string() }) });

async function request<T>(path: string, schema: ZodType<T>, init: RequestInit, signal?: AbortSignal): Promise<ApiResponse<T>> {
  const timeout = AbortSignal.timeout(init.method === "POST" ? 25000 : 5000);
  const response = await fetch(env.apiUrl + path, {
    ...init,
    credentials: "include",
    headers: { Accept: "application/json", ...init.headers },
    cache: "no-store",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  const body: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const problem = errorSchema.safeParse(body).data?.error;
    throw new ApiRequestError(response.status, problem?.code ?? "REQUEST_FAILED", problem?.message ?? "The request failed");
  }
  return z.object({ success: z.literal(true), data: schema, requestId: z.string() }).parse(body);
}

export function getApiData<T>(path: string, schema: ZodType<T>, signal?: AbortSignal, headers?: Record<string, string>) {
  return request(path, schema, { headers }, signal);
}

export function postApiData<T>(path: string, body: unknown, schema: ZodType<T>) {
  return mutateApiData(path, "POST", body, schema);
}

export function mutateApiData<T>(path: string, method: "POST" | "PATCH" | "DELETE", body: unknown, schema: ZodType<T>, headers?: Record<string, string>) {
  const file = typeof File !== "undefined" && body instanceof File ? body : undefined;
  return request(path, schema, {
    method,
    headers: { ...headers, "Content-Type": file?.type ?? "application/json", "X-VEYON-CSRF": "1" },
    body: file ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
}
