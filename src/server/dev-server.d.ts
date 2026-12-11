/**
 * `true` only in the Worker the Vite dev server (`pnpm dev`) runs; replaced at compile time by the `define`
 * in vite.config.ts (`command === "serve"`). Every build, whatever its mode or NODE_ENV, gets `false`.
 * Undefined where vite.config.ts is not used (e.g. the Workers Vitest integration): read it through
 * `typeof`.
 */
declare const __CHATPOP_DEV_SERVER__: boolean;
