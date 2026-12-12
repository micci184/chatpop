import { describe, expect, it } from "vitest";
import deployWorkflow from "../../.github/workflows/deploy.yml?raw";
import {
  checkDeployRequest,
  committedEmergencyStop,
  DEPLOY_REF,
  type DeployRequest,
  OPEN_CONFIRMATION,
} from "../../scripts/deploy-guard-rules";
import { TURNSTILE_TEST_SITE_KEYS } from "../../src/shared/turnstile";
import wranglerText from "../../wrangler.jsonc?raw";

// The manual deploy workflow (I-28): the guard's rules, and static checks of the workflow file itself, so a
// later edit cannot quietly make it run on push, widen its permissions or leak credentials.

const REAL_SITE_KEY = "0x4AAAAAAAzqDistinctiveSiteKey";
const stopped = (value: string) => JSON.stringify({ vars: { EMERGENCY_STOP: value } });

function request(overrides: Partial<DeployRequest> = {}): DeployRequest {
  return {
    ref: DEPLOY_REF,
    emergencyStop: "on",
    confirmation: "",
    siteKey: "",
    wranglerText: stopped("off"),
    cloudflareEnv: "",
    ...overrides,
  };
}

const open = (overrides: Partial<DeployRequest> = {}) =>
  request({
    emergencyStop: "off",
    confirmation: OPEN_CONFIRMATION,
    siteKey: REAL_SITE_KEY,
    ...overrides,
  });

describe("checkDeployRequest", () => {
  it("allows a stopped deploy of main without a sitekey", () => {
    const decision = checkDeployRequest(request());
    expect(decision.ok).toBe(true);
    expect(decision.notes.join(" ")).toContain("EMERGENCY_STOP=on");
  });

  it("allows opening the service only with the confirmation, a real sitekey and a committed off", () => {
    expect(checkDeployRequest(open())).toEqual({
      ok: true,
      errors: [],
      notes: ["EMERGENCY_STOP=off: the deployed service accepts users."],
    });
  });

  it.each(["refs/heads/feature", "refs/tags/v1.0.0", "refs/pull/1/merge", "main"])(
    "refuses ref %s",
    (ref) => {
      expect(checkDeployRequest(request({ ref })).ok).toBe(false);
    },
  );

  it.each([
    ["no confirmation", { confirmation: "" }],
    ["a wrong confirmation", { confirmation: "yes" }],
    ["a confirmation in other case", { confirmation: "Open the service" }],
    ["no sitekey", { siteKey: "" }],
    ["a test sitekey", { siteKey: TURNSTILE_TEST_SITE_KEYS.pass }],
    ["a durable stop in the committed config", { wranglerText: stopped("on") }],
    ["a committed config without the variable", { wranglerText: "{}" }],
    ["an unreadable config", { wranglerText: "{" }],
  ])("refuses to open the service with %s", (_, overrides) => {
    expect(checkDeployRequest(open(overrides)).ok).toBe(false);
  });

  it("refuses to lift a live stop that is not committed, unless lift_live_stop is set", () => {
    // Stopped earlier with `--var EMERGENCY_STOP:on`; the committed config still says off.
    expect(checkDeployRequest(open({ liveEmergencyStop: "on" })).ok).toBe(false);
    expect(checkDeployRequest(open({ liveEmergencyStop: "unknown" })).ok).toBe(false);
    expect(checkDeployRequest(open({ liveEmergencyStop: "" })).ok).toBe(false);
    expect(checkDeployRequest(open({ liveEmergencyStop: "on", liftLiveStop: true })).ok).toBe(true);
    expect(checkDeployRequest(open({ liveEmergencyStop: "off" })).ok).toBe(true);
    // The flag never overrides the other conditions.
    expect(
      checkDeployRequest(open({ liveEmergencyStop: "on", liftLiveStop: true, confirmation: "" }))
        .ok,
    ).toBe(false);
    // Deploying stopped is always allowed, whatever is live.
    expect(checkDeployRequest(request({ liveEmergencyStop: "on" })).ok).toBe(true);
    expect(checkDeployRequest(request({ liveEmergencyStop: "unknown" })).ok).toBe(true);
  });

  it.each(["", "ON", "false", "maybe"])("refuses emergency_stop %j", (emergencyStop) => {
    expect(checkDeployRequest(request({ emergencyStop })).ok).toBe(false);
  });

  it("keeps a durable stop when deploying stopped", () => {
    expect(checkDeployRequest(request({ wranglerText: stopped("on") })).ok).toBe(true);
  });

  it("reads the emergency stop of the selected Cloudflare environment", () => {
    const config = JSON.stringify({
      vars: { EMERGENCY_STOP: "off" },
      env: { production: { vars: { EMERGENCY_STOP: "on" } }, staging: {} },
    });
    expect(committedEmergencyStop(config, "")).toBe("off");
    expect(committedEmergencyStop(config, "production")).toBe("on");
    expect(checkDeployRequest(open({ wranglerText: config, cloudflareEnv: "production" })).ok).toBe(
      false,
    );
    expect(checkDeployRequest(request({ wranglerText: config, cloudflareEnv: "staging" })).ok).toBe(
      false,
    );
  });

  it("never echoes the sitekey or the typed confirmation", () => {
    const decisions = [
      checkDeployRequest(open({ confirmation: "zq-distinctive-typed-text" })),
      checkDeployRequest(open({ ref: "refs/heads/zq-distinctive-branch" })),
      checkDeployRequest(open()),
    ];
    const text = JSON.stringify(decisions);
    expect(text).not.toContain(REAL_SITE_KEY);
    expect(text).not.toContain("zq-distinctive");
  });

  it("accepts the repository's committed config for a stopped deploy", () => {
    expect(checkDeployRequest(request({ wranglerText })).ok).toBe(true);
  });
});

/** Top-level YAML block `name:` (up to the next unindented key). */
function block(name: string): string {
  const match = new RegExp(`^${name}:.*\\n((?:[ #].*\\n|\\n)*)`, "m").exec(deployWorkflow);
  return match?.[1] ?? "";
}

/** The steps of a job, by name, in order. */
function stepNames(job: string): string[] {
  const jobText =
    new RegExp(`^  ${job}:\\n((?:    .*\\n|\\n)*)`, "m").exec(deployWorkflow)?.[1] ?? "";
  return [...jobText.matchAll(/^ {6}- name: (.+)$/gm)].map((m) => m[1] ?? "");
}

function stepRun(job: string, step: string): string {
  const jobText =
    new RegExp(`^  ${job}:\\n((?:    .*\\n|\\n)*)`, "m").exec(deployWorkflow)?.[1] ?? "";
  const start = jobText.indexOf(`- name: ${step}\n`);
  const next = jobText.indexOf("\n      - name:", start + 1);
  return jobText.slice(start, next === -1 ? undefined : next);
}

describe(".github/workflows/deploy.yml", () => {
  it("starts only by manual dispatch", () => {
    const triggers = block("on");
    expect(triggers).toMatch(/^ {2}workflow_dispatch:/m);
    expect([...triggers.matchAll(/^ {2}(\w+):/gm)].map((m) => m[1])).toEqual(["workflow_dispatch"]);
  });

  it("defaults to keeping the service stopped", () => {
    expect(block("on")).toMatch(/emergency_stop:[\s\S]*?default: "on"/);
  });

  it("grants no permissions beyond reading the repository", () => {
    expect(deployWorkflow).toMatch(/^permissions: \{\}$/m);
    const grants = [...deployWorkflow.matchAll(/^ {6}(\S+): (\S+)$/gm)].filter((m) =>
      deployWorkflow.slice(0, m.index).trimEnd().endsWith("permissions:"),
    );
    expect(grants.map((m) => `${m[1]}: ${m[2]}`)).toEqual(["contents: read", "contents: read"]);
    expect(deployWorkflow).not.toMatch(/: write\b/);
    expect(deployWorkflow).not.toContain("id-token");
  });

  it("pins every action to a full commit SHA", () => {
    const uses = [...deployWorkflow.matchAll(/uses: (\S+)/g)].map((m) => m[1] ?? "");
    expect(uses.length).toBeGreaterThan(0);
    for (const action of uses) expect(action).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/);
  });

  it("deploys only from a job gated by the cloudflare environment", () => {
    expect(stepNames("deploy")).toContain("Deploy");
    expect(deployWorkflow).toMatch(/^ {2}deploy:\n(?: {4}.*\n)*? {4}environment: cloudflare$/m);
    expect(deployWorkflow).toMatch(/^ {2}deploy:\n(?: {4}.*\n)*? {4}needs: verify$/m);
    expect(stepNames("verify")).not.toContain("Deploy");
  });

  it("runs every check before deploying", () => {
    const verify = stepNames("verify")
      .map((name) => stepRun("verify", name))
      .join("\n");
    for (const command of [
      "node scripts/deploy-guard.ts",
      "pnpm lint",
      "pnpm format:check",
      "pnpm typecheck",
      "pnpm check:deploy",
      "pnpm test",
      "pnpm build",
      "pnpm test:e2e",
    ]) {
      expect(verify).toContain(command);
    }
    const steps = stepNames("deploy");
    const deployAt = steps.indexOf("Deploy");
    for (const before of [
      "Unpack the checked bundle",
      "Deploy config check",
      "Read the live emergency stop",
      "Deploy guard",
    ]) {
      expect(steps.indexOf(before)).toBeGreaterThanOrEqual(0);
      expect(steps.indexOf(before)).toBeLessThan(deployAt);
    }
    expect(stepRun("deploy", "Deploy guard")).toContain("steps.live.outputs.live");
  });

  it("deploys the bundle built and checked in verify, without rebuilding", () => {
    const verify = stepNames("verify");
    expect(verify.slice(verify.indexOf("Build"))).toEqual([
      "Build",
      "Check the build",
      "Record the build",
      "Pack the bundle",
      "Upload the bundle",
      "Upload the build record",
    ]);
    expect(stepRun("verify", "Check the build")).toContain("node scripts/check-dist.ts");
    const deployJob = stepNames("deploy")
      .map((name) => stepRun("deploy", name))
      .join("\n");
    expect(deployJob).not.toMatch(/pnpm (run )?build|vite build/);
    expect(stepRun("deploy", "Unpack the checked bundle")).toContain(
      "needs.verify.outputs.bundle_sha256",
    );
    expect(stepRun("deploy", "Unpack the checked bundle")).toContain("sha256sum --check --strict");
  });

  it("is reproducible: frozen lockfile, Node from .nvmrc, production build, no shared cache", () => {
    const installs = [...deployWorkflow.matchAll(/run: pnpm install.*/g)].map((m) => m[0]);
    expect(installs).toEqual([
      "run: pnpm install --frozen-lockfile",
      "run: pnpm install --frozen-lockfile",
    ]);
    expect(deployWorkflow.match(/node-version-file: \.nvmrc/g)).toHaveLength(2);
    expect(deployWorkflow).not.toMatch(/^\s+cache:/m);
    expect(stepRun("verify", "Build")).toContain("NODE_ENV: production");
    expect(stepRun("verify", "Record the build")).toContain("pnpm-lock.yaml sha256");
    expect(stepRun("verify", "Pack the bundle")).toContain("--sort=name --mtime=");
  });

  it("always passes the emergency stop explicitly", () => {
    expect(stepRun("deploy", "Deploy")).toContain(
      'wrangler deploy --var "EMERGENCY_STOP:$DEPLOY_EMERGENCY_STOP"',
    );
    expect(deployWorkflow.match(/exec wrangler deploy/g)).toHaveLength(1);
  });

  it("passes inputs and secrets only through env, and credentials only where Wrangler needs them", () => {
    for (const line of deployWorkflow.split("\n")) {
      if (/\$\{\{\s*(inputs|secrets|vars)\./.test(line)) {
        expect(line).toMatch(/^ {10}[A-Z_]+: \$\{\{ (inputs|secrets|vars)\.\w+ \}\}$/);
      }
    }
    const secrets = [...deployWorkflow.matchAll(/secrets\.(\w+)/g)].map((m) => m[1]);
    expect(new Set(secrets)).toEqual(
      new Set(["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID", "DEPLOY_BASE_URL"]),
    );
    const withCredentials = ["Read the live emergency stop", "Deploy"];
    for (const step of withCredentials) {
      expect(stepRun("deploy", step)).toContain("secrets.CLOUDFLARE_API_TOKEN");
    }
    for (const step of stepNames("deploy").filter((name) => !withCredentials.includes(name))) {
      expect(stepRun("deploy", step)).not.toMatch(/CLOUDFLARE_(API_TOKEN|ACCOUNT_ID)/);
    }
    expect(
      stepNames("verify")
        .map((s) => stepRun("verify", s))
        .join(""),
    ).not.toContain("secrets.");
  });

  it("keeps Wrangler's and curl's output, URLs and identifiers out of the log", () => {
    const deploy = stepRun("deploy", "Deploy");
    expect(deploy).toMatch(/wrangler deploy [^\n]*> "\$log" 2>&1/);
    // On failure: exit status and error codes only, never the log body.
    expect(deploy).toContain("grep -Eo '\\[code: [0-9]+\\]' \"$log\"");
    for (const line of deploy.split("\n").filter((l) => l.includes('"$log"'))) {
      expect(line).toMatch(/> "\$log" 2>&1|grep -Eo|rm -f/);
    }
    expect(deployWorkflow).not.toMatch(/\b(cat|sed|tail|head|less)\b[^\n]*\$log/);
    expect(stepRun("deploy", "Smoke test")).toContain("-o /dev/null");
    expect(stepRun("deploy", "Smoke test")).toContain("2>/dev/null");
    expect(stepRun("deploy", "Read the live emergency stop")).toContain(
      "node scripts/live-emergency-stop.ts",
    );
    expect(deployWorkflow).not.toMatch(/https?:\/\/(?!claude\.com)/);
    expect(deployWorkflow).not.toMatch(/\b[0-9a-f]{32}\b/);
    expect(deployWorkflow).not.toMatch(/\bset -x\b|ACTIONS_STEP_DEBUG/);
  });
});
