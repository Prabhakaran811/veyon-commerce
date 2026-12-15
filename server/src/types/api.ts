export type ApiSuccess<T> = { success: true; data: T; requestId: string };
export type ApiFailure = {
  success: false;
  error: { code: string; message: string };
  requestId: string;
};
