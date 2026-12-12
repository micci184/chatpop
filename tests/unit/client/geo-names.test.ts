import { describe, expect, it } from "vitest";
import { subdivisionNames } from "../../../src/client/geo/names";

// GEO-01: subdivision names load per country, in the display language.

describe("subdivisionNames", () => {
  it("returns a country's names in each display language", async () => {
    expect((await subdivisionNames("JP", "ja")).get("JP-13")).toBe("東京都");
    expect((await subdivisionNames("JP", "en")).get("JP-13")).toBe("Tokyo");
    expect((await subdivisionNames("KR", "ko")).get("KR-11")).toBe("서울특별시");
    expect((await subdivisionNames("CN", "zh-Hans")).get("CN-GD")).toBe("广东省");
    expect((await subdivisionNames("TW", "zh-Hant")).get("TW-TPE")).toBe("臺北市");
    expect((await subdivisionNames("JP", "ja")).size).toBe(47);
  });

  it("is empty for a country without subdivisions or an unknown code", async () => {
    expect((await subdivisionNames("VA", "en")).size).toBe(0);
    expect((await subdivisionNames("other", "en")).size).toBe(0);
    expect((await subdivisionNames("../x", "en")).size).toBe(0);
  });
});
