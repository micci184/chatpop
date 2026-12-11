/**
 * Bindings seen by the Worker: the generated `Env` (wrangler.jsonc, including required secrets) plus
 * development-only variables that exist only in a local `.dev.vars` and therefore never appear in the
 * generated types or in any deployed configuration.
 */
export type AppBindings = Env & {
  /**
   * `"true"` enables the development Turnstile stub, and only for requests to a loopback host
   * (see src/server/security/human-verification.ts). Never set it in wrangler.jsonc or as a secret.
   */
  DEV_TURNSTILE_STUB?: string;
};
