import type { Request, Response } from "express";
import type { ApiFailure, ApiSuccess } from "../types/api";

export function sendData<T>(req: Request, res: Response, data: T) {
  const body: ApiSuccess<T> = { success: true, data, requestId: String(req.id) };
  res.json(body);
}

export class ApiError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) {
    super(message);
  }
}

export function sendError(req: Request, res: Response, error: ApiError) {
  const body: ApiFailure = {
    success: false,
    error: { code: error.code, message: error.message },
    requestId: String(req.id),
  };
  res.status(error.status).json(body);
}
