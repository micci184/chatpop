import { describe, expect, it } from "vitest";
import {
  nextIdeaIndex,
  TOPIC_IDEA_COPY,
  TOPIC_IDEA_COUNT,
  TOPIC_IDEAS,
} from "../../../src/client/features/icebreakers/ideas";
import { LOCALES } from "../../../src/client/i18n/locale";
import { MessageTextSchema } from "../../../src/shared/schemas";

// ICEBREAK-01: static, optional topic ideas.
describe("topic ideas", () => {
  it("has 20–30 ideas, the same number in every display language", () => {
    expect(TOPIC_IDEA_COUNT).toBeGreaterThanOrEqual(20);
    expect(TOPIC_IDEA_COUNT).toBeLessThanOrEqual(30);
    for (const locale of LOCALES) expect(TOPIC_IDEAS[locale]).toHaveLength(TOPIC_IDEA_COUNT);
  });

  it.each(LOCALES)("are distinct, single-line, valid message text (%s)", (locale) => {
    const ideas = TOPIC_IDEAS[locale];
    expect(new Set(ideas).size).toBe(ideas.length);
    for (const idea of ideas) {
      expect(idea.trim()).toBe(idea);
      expect(idea).not.toMatch(/\n/);
      expect(MessageTextSchema.safeParse(idea).success, idea).toBe(true);
    }
    const copy = TOPIC_IDEA_COPY[locale];
    for (const text of Object.values(copy)) expect(text.trim()).not.toBe("");
  });

  // Spot-check of the content rule (ideas.ts). The full rule is checked by reading the list in review; these
  // words, reviewed by hand per language, catch the obvious slips: names, age, where someone is, school or
  // work, contact details, photos, relationships, money, health, politics, religion.
  const DENY: Record<(typeof LOCALES)[number], RegExp> = {
    ja: /名前|年齢|何歳|性別|住所|住んで|どこ出身|学校|仕事|職業|会社|連絡先|電話|メール|LINE|写真|恋人|彼氏|彼女|結婚|お金|給料|病気|健康|政治|宗教/,
    en: /\b(name|age|old are|gender|address|live|from|school|job|work|company|contact|phone|email|photo|picture|boyfriend|girlfriend|partner|married|dating|money|salary|health|sick|politic|religio)/i,
    ko: /이름|나이|몇 살|성별|주소|사는 곳|어디 살|학교|직업|회사|연락처|전화|이메일|사진|애인|남자친구|여자친구|결혼|돈|월급|건강|병|정치|종교/,
    "zh-Hans":
      /名字|年龄|几岁|性别|地址|住在|哪里人|学校|工作|职业|公司|联系方式|电话|邮箱|照片|男朋友|女朋友|恋人|结婚|钱|工资|健康|生病|政治|宗教/,
    "zh-Hant":
      /名字|年齡|幾歲|性別|地址|住在|哪裡人|學校|工作|職業|公司|聯絡方式|電話|信箱|照片|男朋友|女朋友|戀人|結婚|錢|薪水|健康|生病|政治|宗教/,
    es: /\b(nombre|edad|años tienes|género|dirección|vives|eres de|escuela|colegio|trabajo|empresa|contacto|teléfono|correo|foto|novio|novia|pareja|casad|dinero|sueldo|salud|enferm|polític|religi)/i,
    fr: /\b(nom|âge|quel âge|genre|adresse|habites|viens d|école|travail|boulot|métier|entreprise|contact|téléphone|e-mail|photo|copain|copine|couple|marié|argent|salaire|santé|malade|politique|religi)/i,
    th: /ชื่อ|อายุ|เพศ|ที่อยู่|อยู่ที่ไหน|โรงเรียน|ทำงาน|อาชีพ|บริษัท|ติดต่อ|เบอร์|อีเมล|รูปถ่าย|แฟน|แต่งงาน|เงิน|เงินเดือน|สุขภาพ|ป่วย|การเมือง|ศาสนา/,
  };
  it.each(LOCALES)("keep to light topics: no deny-listed words (%s)", (locale) => {
    for (const idea of TOPIC_IDEAS[locale]) expect(idea, idea).not.toMatch(DENY[locale]);
  });
});

describe("nextIdeaIndex", () => {
  it("never repeats the current idea and reaches every other one", () => {
    for (let current = 0; current < TOPIC_IDEA_COUNT; current++) {
      const seen = new Set<number>();
      for (let step = 0; step < TOPIC_IDEA_COUNT - 1; step++) {
        const next = nextIdeaIndex(
          current,
          TOPIC_IDEA_COUNT,
          () => (step + 0.5) / (TOPIC_IDEA_COUNT - 1),
        );
        expect(next).not.toBe(current);
        expect(next).toBeGreaterThanOrEqual(0);
        expect(next).toBeLessThan(TOPIC_IDEA_COUNT);
        seen.add(next);
      }
      expect(seen.size).toBe(TOPIC_IDEA_COUNT - 1);
    }
    // The largest value Math.random can return still stays in range.
    expect(nextIdeaIndex(0, TOPIC_IDEA_COUNT, () => 0.999_999_999)).toBe(TOPIC_IDEA_COUNT - 1);
  });

  it("picks any idea the first time", () => {
    expect(nextIdeaIndex(null, 24, () => 0)).toBe(0);
    expect(nextIdeaIndex(null, 24, () => 0.999_999_999)).toBe(23);
  });
});
