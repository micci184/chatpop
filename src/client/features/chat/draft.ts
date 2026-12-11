import { LIMITS } from "../../../config/limits";
import { codePointLength, findTextProblem, type TextProblem } from "../../../shared/schemas/common";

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

const problemMessage: Record<Exclude<TextProblem, "empty">, string> = {
  too_long: `${LIMITS.messageMaxCodePoints}文字以内で入力してください。`,
  too_many_lines: `改行は${LIMITS.messageMaxLineBreaks}回までです。`,
  forbidden_char: "送信できない文字（制御文字や文字の向きを変える記号など）が含まれています。",
};

/** Check a draft with the same rules the server applies (`findTextProblem`, docs/protocol.md §3). */
export function checkDraft(raw: string): DraftCheck {
  const text = normalizeDraft(raw);
  const length = codePointLength(text);
  const problem = findTextProblem(text);
  if (problem === null) return { text, length, sendable: true, error: null };
  if (problem === "empty") {
    // Whitespace only: nothing to say yet. Only invisible characters: say so.
    const error = /^\s*$/u.test(text) ? null : "表示される文字を入力してください。";
    return { text, length, sendable: false, error };
  }
  return { text, length, sendable: false, error: problemMessage[problem] };
}
