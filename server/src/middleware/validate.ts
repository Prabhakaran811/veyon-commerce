import type { RequestHandler } from "express";
import type { ZodType } from "zod";
import { ApiError } from "../utils/response";

export function validate(source: "body" | "params" | "query", schema: ZodType): RequestHandler {
  return (req, res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) return next(new ApiError(400, "INVALID_REQUEST", "Invalid " + source));
    res.locals.validated = { ...res.locals.validated, [source]: result.data };
    next();
  };
}
