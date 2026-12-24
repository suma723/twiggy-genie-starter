import type { CommerceErrorCode } from "@twiggy/shared";

export class CommerceError extends Error {
  readonly code: CommerceErrorCode;
  readonly status: 400 | 403 | 404 | 409;
  readonly details?: Record<string, unknown>;

  constructor(
    code: CommerceErrorCode,
    message: string,
    status: 400 | 403 | 404 | 409,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "CommerceError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}
