import { DurableObject } from "cloudflare:workers";
import { TRANSLATION } from "../../config/translation";
import {
  type BudgetDecision,
  type DayCount,
  decide,
  expiredWindows,
  type SessionWindow,
  utcDay,
} from "../translation/budget";

const DAY_KEY = "day";

/**
 * The server translation budget (TRANS-02, operator decision 3, docs/translation-plan.md §7): one instance,
 * separate from the Matching Coordinator, which translation never touches. It holds one number per UTC day
 * (in memory and in its own storage, so a restart does not reset the day) and each session's one-minute
 * window (in memory only). Never text, language or partner data.
 */
export class TranslationBudget extends DurableObject<Env> {
  private day: DayCount | null = null;
  private readonly windows = new Map<string, SessionWindow>();

  /** Count one server translation for `sessionId`, or refuse it. */
  async take(sessionId: string, now: number = Date.now()): Promise<BudgetDecision> {
    if (this.day === null) {
      this.day = (await this.ctx.storage.get<DayCount>(DAY_KEY)) ?? { day: utcDay(now), used: 0 };
    }
    for (const key of expiredWindows(this.windows, now)) this.windows.delete(key);
    const result = decide(TRANSLATION, this.day, this.windows.get(sessionId), now);
    if (result.window) this.windows.set(sessionId, result.window);
    if (result.decision === "ok" || result.day.day !== this.day.day) {
      this.day = result.day;
      // One small value, overwritten: the previous day's count goes with it.
      await this.ctx.storage.put(DAY_KEY, this.day);
    }
    return result.decision;
  }
}
