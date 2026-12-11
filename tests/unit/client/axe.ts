import axe from "axe-core";
import { expect } from "vitest";

/**
 * Rules checked on every screen: WCAG 2.0–2.2 A/AA plus axe's best practices.
 *
 * `color-contrast` cannot be decided here: happy-dom has no layout or computed colors, so axe reports
 * it as "incomplete", never as a violation. Contrast is covered by the token-pair check
 * (tests/unit/client/contrast.test.ts) and by running axe in a real browser (docs/accessibility.md).
 */
const RUN_OPTIONS: axe.RunOptions = {
  runOnly: {
    type: "tag",
    values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"],
  },
  resultTypes: ["violations"],
};

/** Violations with this impact fail the build (issue #17: "no serious violations"). */
const BLOCKING: ReadonlySet<string> = new Set(["serious", "critical"]);

function describeViolations(violations: axe.Result[]): string {
  return violations
    .map(
      (v) => `${v.id} (${v.impact}): ${v.help}\n${v.nodes.map((n) => `  - ${n.html}`).join("\n")}`,
    )
    .join("\n");
}

/**
 * Runs axe over the whole document (so landmarks, the page title and `lang` are checked too) and
 * fails on any serious or critical violation. Minor / moderate findings fail as well, unless the
 * caller lists the rule in `allow` with a reason in the test.
 */
export async function expectNoAxeViolations(allow: readonly string[] = []): Promise<void> {
  const results = await axe.run(document, RUN_OPTIONS);
  const failing = results.violations.filter(
    (v) => BLOCKING.has(v.impact ?? "") || !allow.includes(v.id),
  );
  expect(failing, describeViolations(failing)).toEqual([]);
}
