/** Bindings seen by the Worker: the generated `Env` from wrangler.jsonc (including required secrets). */
export type AppBindings = Env & {
  /**
   * The previous stamp secret during a rotation (optional, docs/operations.md): stamps signed with it are
   * still accepted for a backup. Not in `secrets.required`.
   */
  readonly PASSPORT_STAMP_SECRET_PREVIOUS?: string;
  /**
   * Workers AI, for translating received messages on the server (TRANS-02). Not in `wrangler.jsonc` by
   * default: the operator adds it when they approve the server path (docs/deployment.md). Without it,
   * `POST /api/translate` answers 503 and browsers translate on the device only or show the original.
   */
  readonly AI?: TranslationAi;
  /** Stops the server translation path alone (`"on"`); docs/operations.md. */
  readonly TRANSLATION_STOP?: string;
};

/** The part of the Workers AI binding the translation route uses. */
export interface TranslationAi {
  run(
    model: string,
    input: { text: string; source_lang: string; target_lang: string },
  ): Promise<unknown>;
}

declare global {
  interface ImportMeta {
    /** Replaced at build time by Vite / Vitest. `DEV` is `false` in `vite build` output. */
    readonly env: { readonly DEV: boolean };
  }
}
