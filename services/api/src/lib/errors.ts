import { DomainError, ErrorCode } from "@vybe/domain";
import type { FastifyError, FastifyInstance } from "fastify";
import { hasZodFastifySchemaValidationErrors } from "fastify-type-provider-zod";

export { DomainError, ErrorCode };

const STATUS: Record<ErrorCode, number> = {
  validation_failed: 400,
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  rate_limited: 429,
  age_restricted: 403,
  region_unavailable: 403,
  mfa_required: 403,
  step_up_required: 403,
  service_unavailable: 503,
  internal_error: 500,
};

export const notFound = (what = "Resource") => new DomainError(ErrorCode.NOT_FOUND, `${what} not found`);
export const forbidden = (msg = "You do not have permission to do that") => new DomainError(ErrorCode.FORBIDDEN, msg);
export const unauthenticated = () => new DomainError(ErrorCode.UNAUTHENTICATED, "Please log in to continue");
export const conflict = (msg: string, details?: unknown) => new DomainError(ErrorCode.CONFLICT, msg, details);
export const invalid = (msg: string, details?: unknown) => new DomainError(ErrorCode.VALIDATION, msg, details);
export const unavailable = (msg: string) => new DomainError(ErrorCode.SERVICE_UNAVAILABLE, msg);

/** Consistent error envelope: { error: { code, message, details?, requestId } } */
export function registerErrorHandler(app: FastifyInstance) {
  app.setErrorHandler((err: FastifyError | DomainError, req, reply) => {
    const requestId = req.id;
    if (err instanceof DomainError) {
      return reply.status(STATUS[err.code]).send({ error: { code: err.code, message: err.message, details: err.details, requestId } });
    }
    if (hasZodFastifySchemaValidationErrors(err)) {
      const details = err.validation.map((v) => {
        const issuePath = (v.params as { issue?: { path?: PropertyKey[] } } | undefined)?.issue?.path;
        return {
          path: (v.instancePath || "").replace(/^\//, "").replace(/\//g, ".") || (issuePath?.map(String).join(".") ?? ""),
          message: v.message,
        };
      });
      return reply.status(400).send({ error: { code: ErrorCode.VALIDATION, message: "Please check the highlighted fields", details, requestId } });
    }
    if (err.statusCode === 429) {
      return reply.status(429).send({ error: { code: ErrorCode.RATE_LIMITED, message: "Too many requests - please wait a moment and try again", requestId } });
    }
    if (err.statusCode && err.statusCode >= 400 && err.statusCode < 500) {
      return reply.status(err.statusCode).send({ error: { code: ErrorCode.VALIDATION, message: err.message, requestId } });
    }
    req.log.error({ err }, "unhandled error");
    return reply.status(500).send({ error: { code: ErrorCode.INTERNAL, message: "Something went wrong on our side", requestId } });
  });

  app.setNotFoundHandler((req, reply) =>
    reply.status(404).send({ error: { code: ErrorCode.NOT_FOUND, message: `No route for ${req.method} ${req.url}`, requestId: req.id } }),
  );
}
