import { describe, expect, it } from "vitest";
import { COUNTRY_CODES } from "../../src/shared/geo";
import { ProfileSchema, REGIONS } from "../../src/shared/schemas";

// GEO-02: country (ISO 3166-1) and its subdivision (ISO 3166-2) in the profile.

const valid = (profile: unknown) => ProfileSchema.safeParse(profile).success;

describe("profile region and subdivision", () => {
  it("offers every current country plus other", () => {
    expect(REGIONS).toEqual([...COUNTRY_CODES, "other"]);
    expect(valid({ region: "IS" })).toBe(true);
    expect(valid({ region: "other" })).toBe(true);
    expect(valid({ region: "EU" })).toBe(false);
    expect(valid({ region: "jp" })).toBe(false);
  });

  it("accepts a subdivision of the chosen country", () => {
    expect(valid({ region: "JP", subdivision: "JP-47" })).toBe(true);
    expect(valid({ region: "US", subdivision: "US-DC" })).toBe(true);
    expect(valid({ region: "ID", subdivision: "ID-JK" })).toBe(true);
    expect(valid({ nickname: "そら", ageGroup: "20s", region: "KR", subdivision: "KR-11" })).toBe(
      true,
    );
  });

  it.each([
    ["no country", { subdivision: "JP-13" }],
    ["another country's", { region: "US", subdivision: "JP-13" }],
    ["other", { region: "other", subdivision: "JP-13" }],
    ["unknown code", { region: "JP", subdivision: "JP-48" }],
    ["a country without data", { region: "VA", subdivision: "VA-01" }],
    ["a place that is itself a country", { region: "CN", subdivision: "CN-TW" }],
    ["a deprecated code", { region: "CN", subdivision: "CN-11" }],
    ["a grouping, not the main level", { region: "ID", subdivision: "ID-JW" }],
    ["lower case", { region: "JP", subdivision: "jp-13" }],
    ["not a string", { region: "JP", subdivision: 13 }],
    ["an inherited key", { region: "JP", subdivision: "__proto__" }],
    ["too long", { region: "JP", subdivision: "JP-1300" }],
  ])("rejects %s", (_name, profile) => {
    expect(valid(profile)).toBe(false);
  });
});
