import type { ProtocolErrorCode } from "../types";
import { CloseCode } from "./constants";

/**
 * Error codes that always end the connection, and the close code that follows them.
 * Every other code is non-fatal: the offending event is dropped and the state is unchanged.
 */
export const FATAL_ERROR_CLOSE_CODES = {
  unsupported_version: CloseCode.protocolError,
  session_expired: CloseCode.sessionExpired,
  session_replaced: CloseCode.sessionReplaced,
  service_unavailable: CloseCode.serviceUnavailable,
} as const satisfies Partial<Record<ProtocolErrorCode, CloseCode>>;

export type FatalErrorCode = keyof typeof FATAL_ERROR_CLOSE_CODES;

export function isFatalErrorCode(code: ProtocolErrorCode): code is FatalErrorCode {
  return Object.hasOwn(FATAL_ERROR_CLOSE_CODES, code);
}
