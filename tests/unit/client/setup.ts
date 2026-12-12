// Component tests are written against the default Japanese copy. The display language now follows the
// browser's languages (I18N-01), and happy-dom reports English, so pin a Japanese browser here; tests
// of the detection itself pass their own language lists.
Object.defineProperty(globalThis.navigator, "languages", {
  configurable: true,
  get: () => ["ja-JP", "ja"],
});
Object.defineProperty(globalThis.navigator, "language", {
  configurable: true,
  get: () => "ja-JP",
});
