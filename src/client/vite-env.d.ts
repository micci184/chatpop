/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Public Turnstile sitekey (I-19); see src/client/features/turnstile/siteKey.ts. */
  readonly VITE_TURNSTILE_SITE_KEY?: string;
}
