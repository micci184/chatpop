import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";

/**
 * Third-party license notices (I-29). The production dependency closure (every package in `dependencies`
 * and, recursively, their `dependencies` and installed `optionalDependencies`) is what ends up in the
 * built SPA and Worker. The build emits its license texts as `THIRD_PARTY_LICENSES.txt` next to the
 * SPA (vite.config.ts), because minification drops the packages' own notices; `docs/licenses.md`
 * lists the same packages and `tests/unit/oss-docs.test.ts` keeps the two in step.
 */

export interface ThirdPartyPackage {
  readonly name: string;
  readonly version: string;
  readonly license: string;
  /** Full license text shipped in the package (LICENSE / LICENCE / COPYING file). */
  readonly licenseText: string;
}

interface PackageJson {
  name: string;
  version: string;
  license?: string;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}

function readPackage(dir: string): PackageJson {
  return JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as PackageJson;
}

/**
 * Where `name` resolves from a package installed at `fromDir`: its own `node_modules`, then the folder it is
 * installed in (pnpm puts a package's dependencies next to it), then the project root.
 */
function resolveDir(name: string, fromDir: string, root: string): string | null {
  const depth = name.split("/").length;
  const installedIn = join(fromDir, ...Array.from({ length: depth }, () => ".."));
  for (const base of [join(fromDir, "node_modules"), installedIn, join(root, "node_modules")]) {
    const candidate = join(base, name);
    if (existsSync(join(candidate, "package.json"))) return realpathSync(candidate);
  }
  return null;
}

function licenseText(dir: string): string {
  const file = readdirSync(dir).find((entry) => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(entry));
  return file ? readFileSync(join(dir, file), "utf8").trim() : "";
}

/** The production dependency closure of the project at `root`, sorted by name. */
export function productionPackages(root: string): ThirdPartyPackage[] {
  const found = new Map<string, ThirdPartyPackage>();
  const visit = (deps: Record<string, string>, fromDir: string, optional: boolean): void => {
    for (const name of Object.keys(deps)) {
      const dir = resolveDir(name, fromDir, root);
      if (dir === null) {
        if (optional) continue;
        throw new Error(`production dependency ${name} is not installed`);
      }
      const pkg = readPackage(dir);
      const key = `${pkg.name}@${pkg.version}`;
      if (found.has(key)) continue;
      found.set(key, {
        name: pkg.name,
        version: pkg.version,
        license: pkg.license ?? "UNKNOWN",
        licenseText: licenseText(dir),
      });
      visit(pkg.dependencies ?? {}, dir, false);
      visit(pkg.optionalDependencies ?? {}, dir, true);
    }
  };
  visit(readPackage(root).dependencies ?? {}, root, false);
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** The notices file: every package, its version and license, and the license text it ships. */
export function renderThirdPartyNotices(packages: readonly ThirdPartyPackage[]): string {
  const sections = packages.map((pkg) =>
    [
      `${pkg.name} ${pkg.version} (${pkg.license})`,
      "",
      pkg.licenseText || "(no license file)",
    ].join("\n"),
  );
  return [
    "Third-party software in this build of chatpop.",
    "chatpop itself is released under the MIT License (see LICENSE in the source repository).",
    "",
    ...sections.flatMap((section) => ["=".repeat(80), section, ""]),
  ].join("\n");
}
