/** Stable error codes shared by API and clients. */
export const ErrorCode = {
  VALIDATION: "validation_failed",
  UNAUTHENTICATED: "unauthenticated",
  FORBIDDEN: "forbidden",
  NOT_FOUND: "not_found",
  CONFLICT: "conflict",
  RATE_LIMITED: "rate_limited",
  AGE_RESTRICTED: "age_restricted",
  REGION_UNAVAILABLE: "region_unavailable",
  MFA_REQUIRED: "mfa_required",
  STEP_UP_REQUIRED: "step_up_required",
  /** An outside service the request depends on (e.g. machine translation) is down or over its limit. */
  SERVICE_UNAVAILABLE: "service_unavailable",
  INTERNAL: "internal_error",
} as const;
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export class DomainError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "DomainError";
  }
}
