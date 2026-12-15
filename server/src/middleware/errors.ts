import type { ErrorRequestHandler, RequestHandler } from "express";
import { ApiError, sendError } from "../utils/response";

export const notFound: RequestHandler = (req, res) => {
  sendError(req, res, new ApiError(404, "NOT_FOUND", "Route not found"));
};

export const handleError: ErrorRequestHandler = (error: unknown, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error instanceof ApiError) return sendError(req, res, error);
  if (typeof error === "object" && error !== null && "type" in error) {
    if (error.type === "entity.parse.failed") {
      return sendError(req, res, new ApiError(400, "INVALID_JSON", "Malformed JSON body"));
    }
    if (error.type === "entity.too.large") {
      return sendError(req, res, new ApiError(413, "BODY_TOO_LARGE", "Request body too large"));
    }
  }
  req.log.error({ errorType: error instanceof Error ? error.name : typeof error }, "Unhandled request error");
  sendError(req, res, new ApiError(500, "INTERNAL_ERROR", "Unexpected server error"));
};
