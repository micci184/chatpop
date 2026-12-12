import { describe, expect, it } from "vitest";
import { checkDist, type DistInput } from "../../scripts/check-dist-rules";
import {
  deployedVersionIds,
  liveEmergencyStop,
  versionEmergencyStop,
} from "../../scripts/live-emergency-stop-rules";
import { TURNSTILE_TEST_SITE_KEYS } from "../../src/shared/turnstile";

// The bundle checks and the live emergency-stop reader of the deploy workflow (I-28).

const SITE_KEY = "0x4AAAAAAAzqDistinctiveBundleKey";

function dist(overrides: Partial<DistInput> = {}): DistInput {
  return {
    workerBundle: 'fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify")',
    clientJs: `load("https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit");k="${SITE_KEY}"`,
    workerConfig: JSON.stringify({ name: "chatpop", vars: { EMERGENCY_STOP: "off" } }),
    deployRedirect: JSON.stringify({ configPath: "../../dist/chatpop/wrangler.json" }),
    siteKey: SITE_KEY,
    ...overrides,
  };
}

describe("checkDist", () => {
  it("accepts a production bundle with the configured sitekey", () => {
    expect(checkDist(dist())).toEqual([]);
    // A stopped deploy may have no sitekey.
    expect(
      checkDist(dist({ siteKey: "", clientJs: dist().clientJs.replace(SITE_KEY, "") })),
    ).toEqual([]);
  });

  it.each([
    ["a missing Worker bundle", { workerBundle: null }],
    ["a Worker without Siteverify", { workerBundle: "export default {}" }],
    [
      "the development-only test-key exception",
      { workerBundle: `${dist().workerBundle};function isTestSecretAllowed(){}` },
    ],
    ["an SPA without the Turnstile script", { clientJs: `k="${SITE_KEY}"` }],
    [
      "a test sitekey in the SPA",
      { clientJs: `${dist().clientJs};t="${TURNSTILE_TEST_SITE_KEYS.pass}"` },
    ],
    ["an SPA built without the configured sitekey", { siteKey: "0x4AAAAAAAzqOtherKey" }],
    ["a missing Worker config", { workerConfig: null }],
    ["an account id in the Worker config", { workerConfig: '{"account_id":"zq"}' }],
    ["a missing deploy redirect", { deployRedirect: null }],
    ["a redirect elsewhere", { deployRedirect: '{"configPath":"../../other/wrangler.json"}' }],
  ])("flags %s", (_, overrides) => {
    expect(checkDist(dist(overrides))).not.toEqual([]);
  });

  it("never echoes the sitekey", () => {
    const problems = checkDist(dist({ siteKey: "0x4AAAAAAAzqNeverEchoed" }));
    expect(JSON.stringify(problems)).not.toContain("zqNeverEchoed");
  });
});

describe("live emergency stop", () => {
  it("finds the version ids of a deployment, whatever the nesting", () => {
    expect(
      deployedVersionIds({
        id: "deployment-1",
        versions: [
          { version_id: "a", percentage: 90 },
          { version_id: "b", percentage: 10 },
        ],
      }),
    ).toEqual(["a", "b"]);
    expect(deployedVersionIds([{ versions: [{ versionId: "c" }] }])).toEqual(["c"]);
    expect(deployedVersionIds({ versions: [] })).toEqual([]);
    expect(deployedVersionIds("not json")).toEqual([]);
  });

  it("reads EMERGENCY_STOP from a version's bindings", () => {
    const version = (text: unknown) => ({
      id: "a",
      resources: {
        bindings: [
          { type: "durable_object_namespace", name: "MATCHING_COORDINATOR" },
          { type: "plain_text", name: "EMERGENCY_STOP", text },
        ],
      },
    });
    expect(versionEmergencyStop(version("on"))).toBe("on");
    expect(versionEmergencyStop(version("off"))).toBe("off");
    expect(versionEmergencyStop({ bindings: [{ name: "EMERGENCY_STOP", value: "on" }] })).toBe(
      "on",
    );
    expect(versionEmergencyStop(version(undefined))).toBeUndefined();
    expect(versionEmergencyStop({ resources: { bindings: [] } })).toBeUndefined();
  });

  it("is off only when every serving version is exactly off, and fails closed otherwise", () => {
    expect(liveEmergencyStop(["off"])).toBe("off");
    expect(liveEmergencyStop(["off", "off"])).toBe("off");
    expect(liveEmergencyStop(["off", "on"])).toBe("on");
    // The Worker treats any value other than off as a stop.
    expect(liveEmergencyStop(["of"])).toBe("on");
    expect(liveEmergencyStop(["off", undefined])).toBe("unknown");
    expect(liveEmergencyStop([])).toBe("unknown");
  });
});
