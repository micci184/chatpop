import { describe, expect, it } from "vitest";
import { LIMITS } from "../../src/config/limits";
import {
  admitConnect,
  admitErrorReply,
  admitFrame,
  DEFAULT_RATE_LIMITS,
  emptyLimitState,
  hit,
  limitStateIdleAt,
  type RateLimitConfig,
  reactionRetryAfterMs,
  recordQueueExit,
  recordReaction,
  recordReport,
  recordSend,
  recordViolation,
  reportRetryAfterMs,
  requeueRetryAfterMs,
  type SessionLimitState,
  SessionLimitStateSchema,
  sendRetryAfterMs,
} from "../../src/server/security/rate-limit";

// Per-session rate limits (I-20) as pure functions; the clock is always passed in.

const T0 = 1_700_000_000_000;
const rate = { count: 3, windowMs: 1_000 };

describe("hit (fixed window)", () => {
  it("allows exactly `count` hits per window, then reports the first one over", () => {
    let window = hit(null, T0, rate);
    expect(window).toEqual({ window: { start: T0, count: 1 }, retryAfterMs: 0, firstOver: false });
    window = hit(window.window, T0 + 10, rate);
    window = hit(window.window, T0 + 20, rate);
    expect(window.retryAfterMs).toBe(0);
    const over = hit(window.window, T0 + 400, rate);
    expect(over).toEqual({ window: { start: T0, count: 4 }, retryAfterMs: 600, firstOver: true });
    const again = hit(over.window, T0 + 999, rate);
    expect(again).toMatchObject({ retryAfterMs: 1, firstOver: false });
  });

  it("starts a new window exactly when the old one is over", () => {
    const full = { start: T0, count: 10 };
    expect(hit(full, T0 + 999, rate).retryAfterMs).toBe(1);
    expect(hit(full, T0 + 1_000, rate)).toEqual({
      window: { start: T0 + 1_000, count: 1 },
      retryAfterMs: 0,
      firstOver: false,
    });
  });

  it("keeps the window when the clock goes backwards (fail closed)", () => {
    const full = { start: T0, count: 3 };
    const result = hit(full, T0 - 5_000, rate);
    expect(result.window.start).toBe(T0);
    expect(result.retryAfterMs).toBe(1_000);
  });
});

describe("message rate (sliding window)", () => {
  const config: RateLimitConfig = { ...DEFAULT_RATE_LIMITS, messageRate: rate };

  it("allows `count` relayed messages per sliding window and says when the next one is allowed", () => {
    let state = emptyLimitState();
    for (const at of [T0, T0 + 100, T0 + 200]) {
      expect(sendRetryAfterMs(state, at, config)).toBe(0);
      state = recordSend(state, at, config);
    }
    expect(sendRetryAfterMs(state, T0 + 300, config)).toBe(700);
    expect(sendRetryAfterMs(state, T0 + 999, config)).toBe(1);
    // Sliding: once the oldest leaves the window one more is allowed, not a whole new batch.
    expect(sendRetryAfterMs(state, T0 + 1_000, config)).toBe(0);
    state = recordSend(state, T0 + 1_000, config);
    expect(sendRetryAfterMs(state, T0 + 1_050, config)).toBe(50);
  });

  it("checking changes nothing, and the log never grows past `count`", () => {
    const state = emptyLimitState();
    sendRetryAfterMs(state, T0, config);
    expect(state).toEqual(emptyLimitState());
    let s = state;
    for (let i = 0; i < 20; i++) s = recordSend(s, T0 + i, config);
    expect(s.sends).toHaveLength(3);
    expect(SessionLimitStateSchema.parse(s)).toEqual(s);
  });

  it("uses LIMITS.messageRate by default (10 per 10 s)", () => {
    let state = emptyLimitState();
    for (let i = 0; i < LIMITS.messageRate.count; i++) state = recordSend(state, T0 + i);
    expect(sendRetryAfterMs(state, T0 + 10)).toBe(LIMITS.messageRate.windowMs - 10);
    expect(sendRetryAfterMs(state, T0 + LIMITS.messageRate.windowMs)).toBe(0);
  });
});

describe("requeue cooldown", () => {
  it("applies for requeueCooldownMs after leaving, to the millisecond", () => {
    const state = recordQueueExit(emptyLimitState(), T0);
    expect(requeueRetryAfterMs(emptyLimitState(), T0)).toBe(0);
    expect(requeueRetryAfterMs(state, T0)).toBe(LIMITS.requeueCooldownMs);
    expect(requeueRetryAfterMs(state, T0 + LIMITS.requeueCooldownMs - 1)).toBe(1);
    expect(requeueRetryAfterMs(state, T0 + LIMITS.requeueCooldownMs)).toBe(0);
    expect(requeueRetryAfterMs(state, T0 - 10_000)).toBe(LIMITS.requeueCooldownMs);
  });
});

describe("frames, error replies, violations and connections", () => {
  const config: RateLimitConfig = {
    ...DEFAULT_RATE_LIMITS,
    frameRate: rate,
    errorReplyRate: { count: 2, windowMs: 1_000 },
    violationRate: { count: 3, windowMs: 5_000 },
    connectRate: { count: 2, windowMs: 60_000 },
  };

  it("admits frames up to frameRate and flags only the first excess frame", () => {
    let state = emptyLimitState();
    const results = Array.from({ length: 6 }, (_, i) => {
      const result = admitFrame(state, T0 + i, config);
      state = result.state;
      return [result.retryAfterMs > 0, result.firstOver];
    });
    expect(results).toEqual([
      [false, false],
      [false, false],
      [false, false],
      [true, true],
      [true, false],
      [true, false],
    ]);
  });

  it("caps error replies per window", () => {
    let state = emptyLimitState();
    const sent = Array.from({ length: 4 }, (_, i) => {
      const result = admitErrorReply(state, T0 + i, config);
      state = result.state;
      return result.send;
    });
    expect(sent).toEqual([true, true, false, false]);
    expect(admitErrorReply(state, T0 + 1_000, config).send).toBe(true);
  });

  it("reports the violation that reaches violationRate", () => {
    let state = emptyLimitState();
    const exceeded = Array.from({ length: 3 }, (_, i) => {
      const result = recordViolation(state, T0 + i, config);
      state = result.state;
      return result.exceeded;
    });
    expect(exceeded).toEqual([false, false, true]);
    // A new window forgives old violations.
    expect(recordViolation(state, T0 + 5_000, config).exceeded).toBe(false);
  });

  it("refuses connections beyond connectRate with the time left in the window", () => {
    let state = emptyLimitState();
    state = admitConnect(state, T0, config).state;
    const second = admitConnect(state, T0 + 1, config);
    expect(second.retryAfterMs).toBe(0);
    const third = admitConnect(second.state, T0 + 10_000, config);
    expect(third.retryAfterMs).toBe(50_000);
  });
});

describe("report rate (I-21)", () => {
  const config: RateLimitConfig = {
    ...DEFAULT_RATE_LIMITS,
    reportRate: { count: 2, windowMs: 60_000 },
  };

  it("allows `count` stored reports per sliding window, then waits for the oldest to leave it", () => {
    let state = emptyLimitState();
    expect(reportRetryAfterMs(state, T0, config)).toBe(0);
    state = recordReport(state, T0, config);
    expect(reportRetryAfterMs(state, T0 + 1, config)).toBe(0);
    state = recordReport(state, T0 + 10_000, config);
    expect(reportRetryAfterMs(state, T0 + 20_000, config)).toBe(40_000);
    expect(reportRetryAfterMs(state, T0 + 60_000, config)).toBe(0);
    // Old entries are dropped and the log never grows past `count`.
    state = recordReport(state, T0 + 70_000, config);
    expect(state.reports).toEqual([T0 + 70_000]);
  });

  it("checking changes nothing and a clock going backwards keeps the window closed", () => {
    const state = recordReport(recordReport(emptyLimitState(), T0, config), T0, config);
    expect(reportRetryAfterMs(state, T0 - 5_000, config)).toBe(60_000);
    expect(state.reports).toHaveLength(2);
  });

  it("keeps the state until the last report leaves its window", () => {
    const state = recordReport(emptyLimitState(), T0, config);
    expect(limitStateIdleAt(state, config)).toBe(T0 + 60_000);
  });

  it("parses limit state saved before I-21 (no `reports`) as having none", () => {
    const { reports: _reports, ...old } = emptyLimitState();
    expect(SessionLimitStateSchema.parse(old).reports).toEqual([]);
  });
});

describe("reaction rate (POP Reactions)", () => {
  const config: RateLimitConfig = {
    ...DEFAULT_RATE_LIMITS,
    reactionRate: { count: 5, windowMs: 10_000 },
    reactionMinIntervalMs: 700,
    reactionIntervalToleranceMs: 0,
  };

  it("needs reactionMinIntervalMs between two accepted reactions, to the millisecond", () => {
    const state = recordReaction(emptyLimitState(), T0, config);
    expect(reactionRetryAfterMs(state, T0, config)).toBe(700);
    expect(reactionRetryAfterMs(state, T0 + 699, config)).toBe(1);
    expect(reactionRetryAfterMs(state, T0 + 700, config)).toBe(0);
  });

  it("accepts the interval minus the jitter tolerance, and no less", () => {
    const tolerant = { ...config, reactionIntervalToleranceMs: 200 };
    const state = recordReaction(emptyLimitState(), T0, tolerant);
    expect(reactionRetryAfterMs(state, T0 + 499, tolerant)).toBe(1);
    expect(reactionRetryAfterMs(state, T0 + 500, tolerant)).toBe(0);
    // The shipped limits have a tolerance, so a client waiting the full interval is never refused.
    expect(LIMITS.reactionIntervalToleranceMs).toBeGreaterThan(0);
    const shipped = recordReaction(emptyLimitState(), T0);
    expect(reactionRetryAfterMs(shipped, T0 + LIMITS.reactionMinIntervalMs - 1)).toBe(0);
  });

  it("allows at most count per sliding window, however they are spaced", () => {
    let state = emptyLimitState();
    for (let i = 0; i < 5; i++) {
      expect(reactionRetryAfterMs(state, T0 + i * 700, config)).toBe(0);
      state = recordReaction(state, T0 + i * 700, config);
    }
    // Fifth at T0+2800; the oldest (T0) leaves the 10 s window at T0+10000.
    expect(reactionRetryAfterMs(state, T0 + 3_500, config)).toBe(6_500);
    expect(reactionRetryAfterMs(state, T0 + 9_999, config)).toBe(1);
    expect(reactionRetryAfterMs(state, T0 + 10_000, config)).toBe(0);
    // The log never grows past `count`.
    state = recordReaction(state, T0 + 10_000, config);
    expect(state.reactions).toHaveLength(5);
  });

  it("is one limit for every kind: the state holds times only", () => {
    const state = recordReaction(emptyLimitState(), T0, config);
    expect(Object.keys(state)).toContain("reactions");
    expect(JSON.stringify(state)).not.toMatch(/good|heart|pop/);
  });

  it("checking changes nothing and a clock going backwards keeps it closed", () => {
    const state = recordReaction(emptyLimitState(), T0, config);
    expect(reactionRetryAfterMs(state, T0 - 5_000, config)).toBe(700);
    expect(state.reactions).toEqual([T0]);
  });

  it("does not touch the message or report limits", () => {
    let state = emptyLimitState();
    for (let i = 0; i < 5; i++) state = recordReaction(state, T0 + i * 1_000, config);
    expect(sendRetryAfterMs(state, T0 + 4_000, config)).toBe(0);
    expect(reportRetryAfterMs(state, T0 + 4_000, config)).toBe(0);
  });

  it("keeps the state until the last reaction leaves its window", () => {
    const state = recordReaction(emptyLimitState(), T0, config);
    expect(limitStateIdleAt(state, config)).toBe(T0 + 10_000);
  });

  it("parses limit state saved before POP Reactions (no `reactions`) as having none", () => {
    const { reactions: _reactions, ...old } = emptyLimitState();
    expect(SessionLimitStateSchema.parse(old).reactions).toEqual([]);
  });
});

describe("limitStateIdleAt", () => {
  it("is null for an empty state and the latest end of any window or cooldown otherwise", () => {
    expect(limitStateIdleAt(emptyLimitState())).toBeNull();
    const state: SessionLimitState = {
      ...emptyLimitState(),
      frames: { start: T0, count: 1 },
      connects: { start: T0, count: 1 },
      sends: [T0 + 5],
      lastQueueExitAt: T0 + 100_000,
    };
    expect(limitStateIdleAt(state)).toBe(T0 + 100_000 + LIMITS.requeueCooldownMs);
    expect(limitStateIdleAt({ ...state, lastQueueExitAt: null })).toBe(
      T0 + LIMITS.connectRate.windowMs,
    );
  });
});

describe("SessionLimitStateSchema", () => {
  it("rejects unknown fields and oversized logs", () => {
    expect(SessionLimitStateSchema.safeParse({ ...emptyLimitState(), ip: "x" }).success).toBe(
      false,
    );
    const sends = Array.from({ length: LIMITS.messageRate.count + 1 }, () => T0);
    expect(SessionLimitStateSchema.safeParse({ ...emptyLimitState(), sends }).success).toBe(false);
  });
});
