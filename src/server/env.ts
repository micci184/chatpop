/** Bindings seen by the Worker: the generated `Env` from wrangler.jsonc (including required secrets). */
export type AppBindings = Env;

declare global {
  interface ImportMeta {
    /** Replaced at build time by Vite / Vitest. `DEV` is `false` in `vite build` output. */
    readonly env: { readonly DEV: boolean };
  }
}
