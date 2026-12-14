import { StampSecretError } from "./passport/stamp";
import { TurnstileSecretError } from "./security/turnstile";
import { SessionSecretError } from "./session";

/**
 * Category of an unhandled error that is safe to log: a fixed label, or the error's class name. Never the
 * message, stack, request, headers (they carry the session cookie), tokens, message bodies or IPs.
 */
export function errorCategory(err: unknown): string {
  if (err instanceof SessionSecretError) return "session_secret_misconfigured";
  if (err instanceof TurnstileSecretError) return "turnstile_secret_misconfigured";
  if (err instanceof StampSecretError) return "stamp_secret_misconfigured";
  if (err instanceof Error && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(err.name)) return err.name;
  return "unknown";
}
