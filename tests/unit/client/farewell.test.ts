import { describe, expect, it } from "vitest";
import { FAREWELL_COPY } from "../../../src/client/features/chat/farewell";
import { LOCALES } from "../../../src/client/i18n/locale";
import { MessageTextSchema } from "../../../src/shared/schemas";

// FAREWELL-01: the canned goodbye goes out as an ordinary chat.send, so it must pass the same rules.
describe("canned goodbyes", () => {
  it.each(LOCALES)("are valid message text and named in the dialog (%s)", (locale) => {
    const copy = FAREWELL_COPY[locale];
    expect(MessageTextSchema.safeParse(copy.farewell).success).toBe(true);
    expect(copy.farewellPreview(copy.farewell)).toContain(copy.farewell);
    expect(copy.farewellPreview(copy.farewell)).toContain(copy.leaveWithGoodbye);
  });
});
