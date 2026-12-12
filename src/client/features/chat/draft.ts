import { LIMITS } from "../../../config/limits";
import { codePointLength, findTextProblem, type TextProblem } from "../../../shared/schemas/common";
import type { Locale, Localized } from "../../i18n/locale";

/**
 * Turn the composer's raw value into the text that is sent: CRLF / CR become LF (protocol §3) and
 * leading / trailing whitespace is dropped. Nothing else is rewritten; the shared rules decide.
 */
export function normalizeDraft(raw: string): string {
  return raw.replace(/\r\n?/g, "\n").trim();
}

export interface DraftCheck {
  /** Normalized text that would be sent. */
  text: string;
  /** Code points of `text`, for the counter. */
  length: number;
  /** True when `text` passes the shared rules and can be sent. */
  sendable: boolean;
  /** Message for the inline error, or null. A blank draft has no error; it just cannot be sent. */
  error: string | null;
}

type DraftProblem = Exclude<TextProblem, "empty"> | "invisible";

export const problemMessage: Localized<Record<DraftProblem, string>> = {
  ja: {
    too_long: `${LIMITS.messageMaxCodePoints}文字以内で入力してください。`,
    too_many_lines: `改行は${LIMITS.messageMaxLineBreaks}回までです。`,
    forbidden_char: "送信できない文字（制御文字や文字の向きを変える記号など）が含まれています。",
    invisible: "表示される文字を入力してください。",
  },
  en: {
    too_long: `Please keep it to ${LIMITS.messageMaxCodePoints} characters or fewer.`,
    too_many_lines: `You can use up to ${LIMITS.messageMaxLineBreaks} line breaks.`,
    forbidden_char:
      "It contains characters that can't be sent (such as control characters or text-direction marks).",
    invisible: "Please enter some visible characters.",
  },
};

/** Check a draft with the same rules the server applies (`findTextProblem`, docs/protocol.md §3). */
export function checkDraft(raw: string, locale: Locale = "ja"): DraftCheck {
  const text = normalizeDraft(raw);
  const length = codePointLength(text);
  const problem = findTextProblem(text);
  if (problem === null) return { text, length, sendable: true, error: null };
  if (problem === "empty") {
    // Whitespace only: nothing to say yet. Only invisible characters: say so.
    const error = /^\s*$/u.test(text) ? null : problemMessage[locale].invisible;
    return { text, length, sendable: false, error };
  }
  return { text, length, sendable: false, error: problemMessage[locale][problem] };
}
