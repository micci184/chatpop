// CLEAN-15 (#198): tests build protocol frames from PROTOCOL_VERSION, so bumping it needs no test edits. A frame,
// JSON text or `/api/ws` query that spells out the current version fails here. Old and unknown versions (e.g.
// `v: 7`, `PROTOCOL_VERSION + 1`) are written on purpose and are not matched.
import { describe, expect, it } from "vitest";
import { PROTOCOL_VERSION } from "../../../src/shared/protocol";

/** Every test source, as text. */
const sources = import.meta.glob<string>("../../**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

function literals(text: string, version: number): string[] {
  const pattern = new RegExp(
    String.raw`(?<![\w.])v\s*:\s*${version}\b|\\?"v\\?"\s*:\s*${version}\b|[?&]v=${version}\b`,
    "g",
  );
  return text.match(pattern) ?? [];
}

describe("protocol version in tests", () => {
  it("reads the test sources", () => {
    expect(Object.keys(sources).length).toBeGreaterThan(50);
    expect(Object.keys(sources)).toContain("../../integration/workerd/harness.ts");
  });

  it("is never spelled out as the current version", () => {
    const found = Object.entries(sources).flatMap(([file, text]) =>
      literals(text, PROTOCOL_VERSION).map((hit) => `${file}: ${hit}`),
    );
    expect(found).toEqual([]);
  });

  it("finds every way of spelling it out", () => {
    const v = PROTOCOL_VERSION;
    expect(literals(`{ v: ${v}, type: "ping" }`, v)).toHaveLength(1);
    expect(literals(`'{"v":${v},"type":"ping"}'`, v)).toHaveLength(1);
    expect(literals(`'{ "type": "ping", "v": ${v} }'`, v)).toHaveLength(1);
    expect(literals(`"/api/ws?v=${v}&x=1"`, v)).toHaveLength(1);
    expect(literals(`{ v: ${v + 1} }, { v: ${v}0 }, { nv: ${v} }`, v)).toEqual([]);
  });
});
