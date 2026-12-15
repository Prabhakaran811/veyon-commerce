import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";

describe("API foundation", () => {
  it("reports liveness without querying the database", async () => {
    const probe = vi.fn(async () => true);
    const response = await request(createApp(probe)).get("/api/v1/health").expect(200);
    expect(response.body).toEqual({
      success: true,
      data: { status: "ok" },
      requestId: response.headers["x-request-id"],
    });
    expect(response.body.requestId).toMatch(/^[\da-f-]{36}$/);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(probe).not.toHaveBeenCalled();
  });

  it("reports readiness for a successful database probe", async () => {
    const response = await request(createApp(async () => true)).get("/api/v1/ready").expect(200);
    expect(response.body.data).toEqual({ status: "ready" });
  });

  it.each([async () => false, async () => { throw new Error("private connection details"); }])(
    "returns a sanitized 503 when the database is unavailable",
    async (probe) => {
      const response = await request(createApp(probe)).get("/api/v1/ready").expect(503);
      expect(response.body).toEqual({
        success: false,
        error: { code: "DATABASE_UNAVAILABLE", message: "Database is unavailable" },
        requestId: response.headers["x-request-id"],
      });
    },
  );

  it.each([
    ["/api/v1/health?unexpected=yes", 400, "INVALID_REQUEST"],
    ["/api/v1/missing", 404, "NOT_FOUND"],
  ] as const)("returns a standard error for %s", async (path, status, code) => {
    const response = await request(createApp(async () => false)).get(path).expect(status);
    expect(response.body.error.code).toBe(code);
    expect(response.body.requestId).toBe(response.headers["x-request-id"]);
  });

  it("handles malformed JSON", async () => {
    const response = await request(createApp(async () => false))
      .post("/api/v1/health").type("json").send("{").expect(400);
    expect(response.body.error.code).toBe("INVALID_JSON");
  });

  it("serves Swagger UI and the OpenAPI contract", async () => {
    const app = createApp(async () => false);
    await request(app).get("/api/v1/docs/").expect(200).expect(/Swagger UI/);
    const response = await request(app).get("/api/v1/openapi.json").expect(200);
    expect(response.body.paths).toMatchObject({
      "/health": { get: expect.any(Object) },
      "/ready": { get: expect.any(Object) },
      "/auth/login": { post: expect.any(Object) },
      "/auth/google/callback": { get: expect.any(Object) },
      "/admin/session": { get: expect.any(Object) },
    });
  });
});
