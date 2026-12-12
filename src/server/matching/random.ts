/**
 * Default randomness for the matching engine: Web Crypto only (available in workerd and Node), never
 * `Math.random`. Tests inject deterministic replacements through `JoinContext`.
 */

/** A uniformly distributed integer in `[0, n)`, by rejection sampling over 32-bit CSPRNG output. */
export function secureRandomIndex(n: number): number {
  if (!Number.isInteger(n) || n <= 0 || n > 2 ** 32) throw new RangeError("invalid range");
  // Largest multiple of n that fits in 2^32; values at or above it would bias the result.
  const limit = 2 ** 32 - (2 ** 32 % n);
  const buffer = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buffer);
    const value = buffer[0] as number;
    if (value < limit) return value % n;
  }
}

/** A new `matchId`: lowercase UUID v4 with 122 random bits (protocol §3), unguessable and never derived. */
export function newMatchId(): string {
  return crypto.randomUUID();
}

/** A new reaction id for `chat.reaction` (POP Reactions): a UUID v4 like `newMatchId`, never client-chosen. */
export function newReactionId(): string {
  return crypto.randomUUID();
}
