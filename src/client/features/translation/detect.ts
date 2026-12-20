import type { Locale } from "../../i18n/locale";

/**
 * Which display language a received message is in (TRANS-02, docs/translation-plan.md §3), worked out on the
 * receiver's device from the text alone: the sender's display language is never sent to the partner
 * (MATCH-01). `null` means "not sure", and such a message is left as it is.
 *
 * A small script check, no dependency: kana → Japanese, Hangul → Korean, Thai → Thai, Han only → Chinese
 * (Traditional or Simplified by characters that differ), Latin → English, Spanish or French by accents and
 * common words. Chrome's Language Detector API, where available, is asked first (`translator.ts`).
 */

const KANA = /[぀-ヿㇰ-ㇿｦ-ﾟ]/gu;
const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힯]/gu;
const THAI = /[฀-๿]/gu;
const HAN = /[㐀-䶿一-鿿豈-﫿]/gu;
const LATIN = /[A-Za-zÀ-ɏ]/gu;

/** Common characters written differently in Traditional and Simplified Chinese (same position, same word). */
const TRADITIONAL =
  "這們個來說國會時對與為還學過發點開關樣問題當經裡讓給見覺東車長門嗎麼聽記謝語網電話難親愛歡錢買賣頭髮";
const SIMPLIFIED =
  "这们个来说国会时对与为还学过发点开关样问题当经里让给见觉东车长门吗么听记谢语网电话难亲爱欢钱买卖头发";

const WORDS: Record<"en" | "es" | "fr", ReadonlySet<string>> = {
  en: new Set(
    "the and is are you i to of it that what how hello hi thanks thank this my your do don't i'm it's where from yes no not have like".split(
      " ",
    ),
  ),
  es: new Set(
    "el los las que y es por para con una muy pero qué cómo estás hola gracias soy eres tú yo también dónde sí bien".split(
      " ",
    ),
  ),
  fr: new Set(
    "le les des et est je tu vous nous une pas pour avec mais bonjour merci c'est très suis es oui où aussi bien salut".split(
      " ",
    ),
  ),
};

const ACCENTS: Record<"es" | "fr", RegExp> = {
  es: /[ñ¿¡áíóú]/giu,
  fr: /[çèêàùœâîôûëïÿ]/giu,
};

function count(text: string, pattern: RegExp): number {
  return text.match(pattern)?.length ?? 0;
}

function chinese(text: string): Locale {
  let traditional = 0;
  let simplified = 0;
  for (const ch of text) {
    if (TRADITIONAL.includes(ch)) traditional += 1;
    if (SIMPLIFIED.includes(ch)) simplified += 1;
  }
  return traditional > simplified ? "zh-Hant" : "zh-Hans";
}

function latin(text: string): Locale | null {
  const words = text.toLowerCase().match(/[\p{L}']+/gu) ?? [];
  const score = { en: 0, es: 0, fr: 0 };
  for (const word of words) {
    for (const language of ["en", "es", "fr"] as const) {
      if (WORDS[language].has(word)) score[language] += 1;
    }
  }
  score.es += 2 * count(text, ACCENTS.es);
  score.fr += 2 * count(text, ACCENTS.fr);
  const ranked = (["en", "es", "fr"] as const)
    .map((language) => [language, score[language]] as const)
    .sort((a, b) => b[1] - a[1]);
  const [first, second] = ranked;
  if (!first || first[1] === 0 || (second && second[1] === first[1])) return null;
  return first[0];
}

export function detectLanguage(text: string): Locale | null {
  const kana = count(text, KANA);
  const hangul = count(text, HANGUL);
  const thai = count(text, THAI);
  const han = count(text, HAN);
  const letters = count(text, LATIN);
  if (kana > 0 && kana + han >= hangul && kana + han >= thai) return "ja";
  if (hangul > 0 && hangul >= thai && hangul >= han) return "ko";
  if (thai > 0 && thai >= han) return "th";
  // One Han character alone (好, 草) is as likely Japanese as Chinese: not sure.
  if (han >= 2 && han >= letters) return chinese(text);
  if (letters >= 2) return latin(text);
  return null;
}
