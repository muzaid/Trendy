import { DomainError, ErrorCode, MFA } from "@vybe/domain";
import { requireUser, type AnyRequest, type SessionUser } from "./session";

const fresh = (at: Date | null, minutes: number) => !!at && Date.now() - at.getTime() < minutes * 60_000;

/**
 * Step-up verification for sensitive business actions (finalising results, broadcasting, changing team access,
 * launching ads). If the person has an authenticator, they must have entered a code in the last 30 minutes.
 */
export function requireStepUp(req: AnyRequest): SessionUser {
  const user = requireUser(req);
  if (user.mfaEnabled && !fresh(user.mfaVerifiedAt, MFA.stepUpMinutes)) {
    throw new DomainError(ErrorCode.STEP_UP_REQUIRED, "Confirm it's you: enter the code from your authenticator app.");
  }
  return user;
}

/** Platform staff gate: 404 for non-staff; when required, a verified authenticator on this session (12 h). */
export function staffGate(req: AnyRequest, mfaRequired: boolean): SessionUser {
  const user = requireUser(req);
  if (user.platformRole !== "moderator" && user.platformRole !== "admin") throw new DomainError(ErrorCode.NOT_FOUND, "Page not found");
  if (mfaRequired) {
    if (!user.mfaEnabled) throw new DomainError(ErrorCode.MFA_REQUIRED, "Staff accounts must set up an authenticator app before using admin tools.");
    if (!fresh(user.mfaVerifiedAt, MFA.staffSessionHours * 60)) throw new DomainError(ErrorCode.STEP_UP_REQUIRED, "Enter the code from your authenticator app to continue.");
  }
  return user;
}
