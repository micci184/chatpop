/**
 * Target of the local load run (I-24). Fixed to the Vite dev server that `playwright.load.config.ts`
 * starts on this machine; there is deliberately no option to point it anywhere else.
 */
export const LOAD_PORT = 5289;
export const LOAD_BASE_URL = `http://localhost:${LOAD_PORT}`;

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Throws unless `url` is a loopback address: load is never generated against a remote host. */
export function assertLoopback(url: string): void {
  const { hostname } = new URL(url);
  if (!LOOPBACK_HOSTS.has(hostname)) {
    throw new Error(`refusing to generate load against a non-loopback host: ${hostname}`);
  }
}
