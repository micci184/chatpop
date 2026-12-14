/** Bindings seen by the Worker: the generated `Env` from wrangler.jsonc (including required secrets). */
export type AppBindings = Env & {
  /**
   * The previous stamp secret during a rotation (optional, docs/operations.md): stamps signed with it are
   * still accepted for a backup. Not in `secrets.required`.
   */
  readonly PASSPORT_STAMP_SECRET_PREVIOUS?: string;
};

declare global {
  interface ImportMeta {
    /** Replaced at build time by Vite / Vitest. `DEV` is `false` in `vite build` output. */
    readonly env: { readonly DEV: boolean };
  }
}
