/**
 * chatpop brand constants (plan §8.1). The name is always lowercase without an exclamation mark,
 * and the copy is fixed; change it here only, after review.
 *
 * Runtime-agnostic (no DOM APIs) so the Worker can reuse it later.
 *
 * Not everything reads from here yet: index.html (title, description) and the Logo alt text still
 * hard-code the name and copy. Centralising those is I-25's job.
 */
export const BRANDING = {
  name: "chatpop",
  tagline: "No names. Just vibes.",
  taglineJa: "知らない誰かと、気ままにおしゃべり。",
  /** Public source repository (the "OSS" link on the landing page). */
  repositoryUrl: "https://github.com/micci184/chatpop",
} as const;

export type Branding = typeof BRANDING;
