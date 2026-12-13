import type { ProtocolErrorCode } from "../types";
import { CloseCode } from "./constants";

/**
 * Error codes that always end the connection, and the close code that follows them.
 * Every other code is non-fatal: the offending event is dropped and the state is unchanged.
 */
export const FATAL_ERROR_CLOSE_CODES = {
  unsupported_version: CloseCode.protocolError,
  policy_violation: CloseCode.policyViolation,
  session_replaced: CloseCode.sessionReplaced,
  session_invalid: CloseCode.sessionInvalid,
  session_expired: CloseCode.sessionInvalid,
  server_busy: CloseCode.serverBusy,
  service_unavailable: CloseCode.serviceUnavailable,
} as const satisfies Partial<Record<ProtocolErrorCode, CloseCode>>;

export type FatalErrorCode = keyof typeof FATAL_ERROR_CLOSE_CODES;

export function isFatalErrorCode(code: ProtocolErrorCode): code is FatalErrorCode {
  return Object.hasOwn(FATAL_ERROR_CLOSE_CODES, code);
}

/** Error codes that must carry `retryAfterMs` (and the only ones that may). */
export const RETRY_AFTER_ERROR_CODES = [
  "rate_limited",
  "queue_full",
  "server_busy",
  "closed",
] as const satisfies readonly ProtocolErrorCode[];

export function requiresRetryAfter(code: ProtocolErrorCode): boolean {
  return (RETRY_AFTER_ERROR_CODES as readonly ProtocolErrorCode[]).includes(code);
}
