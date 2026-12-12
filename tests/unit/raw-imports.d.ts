// `?raw` imports (Vite) for unit tests that check committed text files, such as wrangler.jsonc and the
// Agent Skills. The client project gets the same declaration from `vite/client`.
declare module "*?raw" {
  const text: string;
  export default text;
}
