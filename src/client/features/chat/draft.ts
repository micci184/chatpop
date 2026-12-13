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
  ko: {
    too_long: `${LIMITS.messageMaxCodePoints}자 이내로 입력해 주세요.`,
    too_many_lines: `줄바꿈은 ${LIMITS.messageMaxLineBreaks}번까지 가능합니다.`,
    forbidden_char: "보낼 수 없는 문자(제어 문자, 글자 방향을 바꾸는 기호 등)가 포함되어 있습니다.",
    invisible: "화면에 보이는 문자를 입력해 주세요.",
  },
  "zh-Hans": {
    too_long: `请输入 ${LIMITS.messageMaxCodePoints} 个字符以内。`,
    too_many_lines: `最多可换行 ${LIMITS.messageMaxLineBreaks} 次。`,
    forbidden_char: "包含无法发送的字符（如控制字符或改变文字方向的符号）。",
    invisible: "请输入可显示的字符。",
  },
  "zh-Hant": {
    too_long: `請輸入 ${LIMITS.messageMaxCodePoints} 個字元以內。`,
    too_many_lines: `最多可換行 ${LIMITS.messageMaxLineBreaks} 次。`,
    forbidden_char: "包含無法傳送的字元（例如控制字元或改變文字方向的符號）。",
    invisible: "請輸入可顯示的字元。",
  },
  es: {
    too_long: `Escribe como máximo ${LIMITS.messageMaxCodePoints} caracteres.`,
    too_many_lines: `Puedes usar hasta ${LIMITS.messageMaxLineBreaks} saltos de línea.`,
    forbidden_char:
      "Contiene caracteres que no se pueden enviar (como caracteres de control o marcas de dirección del texto).",
    invisible: "Escribe algún carácter visible.",
  },
  fr: {
    too_long: `Limitez-vous à ${LIMITS.messageMaxCodePoints} caractères.`,
    too_many_lines: `Vous pouvez utiliser jusqu’à ${LIMITS.messageMaxLineBreaks} sauts de ligne.`,
    forbidden_char:
      "Le message contient des caractères qui ne peuvent pas être envoyés (caractères de contrôle ou marques de direction du texte, par exemple).",
    invisible: "Saisissez au moins un caractère visible.",
  },
  th: {
    too_long: `พิมพ์ได้ไม่เกิน ${LIMITS.messageMaxCodePoints} ตัวอักษร`,
    too_many_lines: `ขึ้นบรรทัดใหม่ได้ไม่เกิน ${LIMITS.messageMaxLineBreaks} ครั้ง`,
    forbidden_char: "มีอักขระที่ส่งไม่ได้ (เช่น อักขระควบคุมหรือเครื่องหมายกำหนดทิศทางข้อความ)",
    invisible: "กรุณาพิมพ์ตัวอักษรที่มองเห็นได้",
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
