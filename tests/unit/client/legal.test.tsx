// The draft service policies (I-31): placeholders stay visible and listed for the operator, the facts match
// the code, the pages render as plain text, and no sentence claims legal compliance.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import legalReview from "../../../docs/legal-review.md?raw";
import {
  CONTACT_PAGE,
  LEGAL_DOCUMENTS,
  PASSPORT_COOKIE,
  PASSPORT_RETENTION_TEXT,
  PASSPORT_TOKEN_TTL_TEXT,
  PRIVACY,
  REPORT_TTL_TEXT,
  SESSION_COOKIE,
  SESSION_TTL_TEXT,
  TERMS,
} from "../../../src/client/features/legal/content";
import {
  type LegalDocument,
  operatorTodo,
  operatorTodos,
  p,
  plainText,
} from "../../../src/client/features/legal/document";
import { formatDuration } from "../../../src/client/features/legal/duration";
import { REPORT_REASON_LABELS } from "../../../src/client/features/safety/copy";
import { LocaleProvider } from "../../../src/client/i18n/locale";
import { DRAFT_NOTICE, LEGAL_CHROME_COPY, LegalPage } from "../../../src/client/pages/LegalPage";
import { LIMITS } from "../../../src/config/limits";
import { PASSPORT } from "../../../src/config/passport";
import { PASSPORT_COOKIE_NAME } from "../../../src/server/passport/cookie";
import { SESSION_COOKIE_NAME } from "../../../src/server/session/cookie";

afterEach(cleanup);

/** Phrases that would state a legal conclusion; only the operator may write those (docs/legal-review.md). */
const LEGAL_CLAIM =
  /適法|合法|遵守|準拠し|問題(は)?ありません|法的に問題|届出(済|をして)|適用されません/;
/** E-mail addresses (ASCII or full-width @) and Japanese phone numbers, with or without separators. */
const CONTACT_DETAILS =
  /[@＠][\w-]+\.[a-z]{2,}|(?<!\d)0\d{9,10}(?!\d)|(?<!\d)0\d{1,4}[-‐－\s]\d{1,4}[-‐－\s]\d{3,4}(?!\d)/;

const statementsOf = (doc: LegalDocument) =>
  plainText(doc).replace(/【運営者が決定: [^】]*】/g, "");

const allKeys = () =>
  new Set(LEGAL_DOCUMENTS.flatMap((doc) => operatorTodos(doc).map((todo) => todo.key)));

describe("operator placeholders", () => {
  it("are exactly the keys listed in docs/legal-review.md, with the pages that use them", () => {
    const rows = [...legalReview.matchAll(/^\| `([a-z-]+)` \| ([a-z, ]+) \|/gm)].map((match) => ({
      key: match[1] ?? "",
      pages: (match[2] ?? "").split(",").map((page) => `/${page.trim()}`),
    }));
    expect(new Set(rows.map((row) => row.key))).toEqual(allKeys());
    for (const row of rows) {
      const using = LEGAL_DOCUMENTS.filter((doc) =>
        operatorTodos(doc).some((todo) => todo.key === row.key),
      ).map((doc) => doc.path);
      expect(using, row.key).toEqual(row.pages);
    }
  });

  it("cover the operator's identity, contact, dates, governing law, age and the laws to check", () => {
    const keys = allKeys();
    for (const key of [
      "operator-name",
      "contact-channel",
      "effective-date",
      "governing-law",
      "age-policy",
      "telecom-business-act",
      "prohibited-additions",
      "cross-border",
      "liability",
    ]) {
      expect(keys.has(key), key).toBe(true);
    }
  });

  it.each(LEGAL_DOCUMENTS.map((doc) => [doc.path, doc] as const))(
    "%s renders every placeholder visibly and shows the draft notice",
    (_path, doc) => {
      render(<LegalPage document={doc} />);
      const rendered = document.querySelectorAll("[data-operator-todo]");
      expect(rendered.length).toBe(operatorTodos(doc).length);
      for (const element of rendered) expect(element.textContent).toMatch(/^【運営者が決定: .+】$/);
      expect(screen.getByTestId("legal-draft-notice").textContent).toBe(DRAFT_NOTICE);
    },
  );

  it("drops the draft notice only once nothing is left to decide", () => {
    const resolved: LegalDocument = {
      ...TERMS,
      lead: ["resolved-lead-probe-7c1e"],
      updated: ["2099-01-01"],
      sections: [{ id: "only", heading: "見出し", blocks: [p("resolved-body-probe-7c1e")] }],
    };
    render(<LegalPage document={resolved} />);
    expect(screen.getByText("resolved-body-probe-7c1e")).toBeTruthy();
    expect(screen.queryByTestId("legal-draft-notice")).toBeNull();
    expect(document.body.textContent).not.toContain(DRAFT_NOTICE);
  });
});

describe("rendering", () => {
  it("renders text as plain text, never as HTML", () => {
    const doc: LegalDocument = {
      ...TERMS,
      lead: ['<img src=x onerror="legal-markup-probe-3f9a">'],
      sections: [
        {
          id: "probe",
          heading: "<b>legal-heading-probe-3f9a</b>",
          blocks: [
            p(
              "<script>legal-script-probe-3f9a</script>",
              operatorTodo("probe", "<i>todo-probe-3f9a</i>"),
            ),
          ],
        },
      ],
    };
    const { container } = render(<LegalPage document={doc} />);
    // The only element of those kinds on the page is the logo in the header, outside the document text.
    expect(container.querySelector("article")?.querySelector("img, b, script, i")).toBeNull();
    expect(container.textContent).toContain('<img src=x onerror="legal-markup-probe-3f9a">');
    expect(container.textContent).toContain("<script>legal-script-probe-3f9a</script>");
    expect(container.textContent).toContain("【運営者が決定: <i>todo-probe-3f9a</i>】");
  });

  it("gives every section an anchor and links to the other pages", () => {
    render(<LegalPage document={PRIVACY} />);
    for (const section of PRIVACY.sections) {
      expect(document.getElementById(section.id), section.id).not.toBeNull();
    }
    expect(screen.getByRole("link", { name: "利用規約" }).getAttribute("href")).toBe("/terms");
    expect(screen.getByRole("link", { name: "お問い合わせ" }).getAttribute("href")).toBe(
      "/contact",
    );
  });
});

describe("facts match the code", () => {
  const privacy = plainText(PRIVACY);
  const terms = plainText(TERMS);

  it("names the real session cookie and lifetime", () => {
    expect(SESSION_COOKIE).toBe(SESSION_COOKIE_NAME);
    expect(SESSION_TTL_TEXT).toBe(formatDuration(LIMITS.sessionTtlMs));
    expect(SESSION_TTL_TEXT).toBe("24時間");
    expect(privacy).toContain(SESSION_COOKIE);
    expect(privacy).toContain(`Cookieは${SESSION_TTL_TEXT}で無効`);
  });

  it("describes POP Passport: connection country, consent, backup, its cookie, retention, deletion and Time Travel (PASS-05)", () => {
    expect(PASSPORT_COOKIE).toBe(PASSPORT_COOKIE_NAME);
    expect(PASSPORT_TOKEN_TTL_TEXT).toBe(formatDuration(PASSPORT.backup.syncTokenTtlMs));
    expect(PASSPORT_RETENTION_TEXT).toBe(formatDuration(PASSPORT.backup.retentionMs));
    expect(privacy).toContain(PASSPORT_COOKIE);
    expect(privacy).toContain(`Cookieは${PASSPORT_TOKEN_TTL_TEXT}で無効`);
    expect(privacy).toContain(`最大${PASSPORT.backup.maxDevices}台`);
    expect(privacy).toContain(`${PASSPORT_RETENTION_TEXT}使われなかったときに自動削除`);
    expect(privacy).toContain("接続元の国・地域（POP Passport）");
    expect(privacy).toContain("相手はあなたの接続元の国・地域を知ることになります");
    expect(privacy).toContain("初期設定はオフ");
    expect(privacy).toContain("Time Travel");
    expect(privacy).toContain("D1");
    expect(terms).toContain("POP Passport");
    expect(terms).toContain("金銭的な価値はなく");
    // A nickname may hold a real name: the drafts never claim that no personal information is held.
    expect(privacy).toContain("個人を特定できる情報になることがあります");
    for (const text of [privacy, terms]) {
      expect(text).not.toMatch(/個人情報を(一切)?(保存|保持|収集|取得)(し|せ)ません/);
    }
  });

  it("states the report retention, block cap and every report reason", () => {
    expect(REPORT_TTL_TEXT).toBe(formatDuration(LIMITS.reportTtlMs));
    expect(REPORT_TTL_TEXT).toBe("30日");
    expect(privacy).toContain(`${REPORT_TTL_TEXT}後に自動削除`);
    expect(privacy).toContain(
      `最大${LIMITS.blockMaxPerSession}件で、それを超えると、そのセッションのいちばん古いブロックと置き換えます`,
    );
    expect(privacy).toContain("削除予定の日時、通報ごとにランダムに作る管理用のID");
    for (const label of Object.values(REPORT_REASON_LABELS)) expect(privacy).toContain(label);
  });

  it("says message bodies are not stored, and names Cloudflare and Turnstile", () => {
    expect(privacy).toContain(
      "会話の本文: 相手に届けるためにサーバーのメモリ上で中継するだけで、保存もログへの記録もしません。",
    );
    expect(privacy).toContain("Cloudflare Turnstile");
    expect(privacy).toContain("利用者のIPアドレスは送りません");
    expect(privacy).toContain("エンドツーエンド暗号化ではありません");
    expect(terms).toContain(`最長${SESSION_TTL_TEXT}）`);
  });

  it("keeps limit state apart from connection state, as the server does (session_limits)", () => {
    const connection = privacy
      .split("\n")
      .find((line) => line.startsWith("・接続中の状態: 待機中"));
    expect(connection).toBeDefined();
    expect(connection).not.toMatch(/カウンタ|回数/);
    expect(privacy).toContain("接続が終わったときにまだ制限が続いている場合はサーバーに保存して");
    // The internal id is in the stored records, so the policy must not say nothing is kept server-side.
    expect(privacy).not.toContain("サーバー側には記録せず");
    expect(privacy).toContain(
      "Cookieに含まれる内部IDは、下記の利用回数の制限・ブロック・通報の記録に",
    );
    expect(privacy).toContain(
      `その記録が保存されているあいだ（通報の記録では最長${REPORT_TTL_TEXT}）`,
    );
  });

  it.each(LEGAL_DOCUMENTS.map((doc) => [doc.path, doc] as const))(
    "%s makes no claim of legal compliance",
    (_path, doc) => {
      // Placeholders may name laws; only the operator's final text may draw conclusions about them.
      expect(statementsOf(doc)).not.toMatch(LEGAL_CLAIM);
    },
  );

  it.each(LEGAL_DOCUMENTS.map((doc) => [doc.path, doc] as const))(
    "%s carries no contact details until the operator adds them",
    (_path, doc) => {
      expect(plainText(doc)).not.toMatch(CONTACT_DETAILS);
    },
  );

  it("leaves the contact channel to the operator", () => {
    expect(operatorTodos(CONTACT_PAGE).map((todo) => todo.key)).toContain("contact-channel");
  });

  // The two absence checks above are only as good as their patterns: show they catch what they target.
  it.each([
    "本サービスは関係法令に適法に運営しています。",
    "運営者は法令を遵守します。",
    "個人情報保護法に準拠しています。",
    "電気通信事業法に準拠した運営です。",
    "法的な問題はありません。",
    "法的に問題ありません。",
    "届出済みです。",
    "出会い系サイト規制法は適用されません。",
  ])("the claim pattern catches %s", (claim) => {
    expect(claim).toMatch(LEGAL_CLAIM);
  });

  it.each([
    "contact-probe@example.org",
    "contact-probe＠example.org",
    "03-1234-5678",
    "0312345678",
    "09012345678",
    "090 1234 5678",
  ])("the contact pattern catches %s", (detail) => {
    expect(`窓口: ${detail}`).toMatch(CONTACT_DETAILS);
  });

  it("the contact pattern leaves the emergency number alone", () => {
    expect("警察（110番）").not.toMatch(CONTACT_DETAILS);
  });
});

describe("formatDuration", () => {
  it.each([
    [24 * 60 * 60_000, "24時間"],
    [90 * 60_000, "1時間30分"],
    [36 * 60 * 60_000, "36時間"],
    [30 * 24 * 60 * 60_000, "30日"],
    [(30 * 24 + 12) * 60 * 60_000, "732時間"],
    [60_000, "1分"],
    [61_500, "1分2秒"],
  ])("writes %i ms exactly as %s", (ms, text) => {
    expect(formatDuration(ms)).toBe(text);
  });

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY])("refuses %s", (ms) => {
    expect(() => formatDuration(ms)).toThrow(RangeError);
  });
});

describe("translations", () => {
  const translated = LEGAL_DOCUMENTS.filter((doc) => doc.translations);
  const locales = ["en", "ko", "zh-Hans", "zh-Hant", "es", "fr", "th"] as const;

  it("only the contact page is translated; the terms and privacy policy stay Japanese (docs/i18n.md)", () => {
    expect(translated.map((doc) => doc.path)).toEqual(["/contact"]);
  });

  it.each(locales)("%s keeps the Japanese sections and placeholders, in order", (locale) => {
    const text = CONTACT_PAGE.translations?.[locale];
    if (!text) throw new Error("missing translation");
    expect(text.sections.map((section) => section.id)).toEqual(
      CONTACT_PAGE.sections.map((section) => section.id),
    );
    expect(operatorTodos(text).map((todo) => todo.key)).toEqual(
      operatorTodos(CONTACT_PAGE).map((todo) => todo.key),
    );
    expect(plainText(text)).not.toMatch(CONTACT_DETAILS);
  });

  it.each(locales)(
    "%s shows the contact page translated, without the Japanese-only note",
    (locale) => {
      render(
        <LocaleProvider initial={locale}>
          <LegalPage document={CONTACT_PAGE} />
        </LocaleProvider>,
      );
      const title = CONTACT_PAGE.translations?.[locale].title ?? "";
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(title);
      expect(screen.getByRole("article").getAttribute("lang")).toBe(locale);
      expect(screen.queryByText(LEGAL_CHROME_COPY[locale].japaneseOnly ?? "")).toBeNull();
      expect(screen.getByRole("article").textContent).not.toContain("運営者への連絡");
      // The placeholders and the draft notice name the marker in the same language, not in Japanese.
      const label = LEGAL_CHROME_COPY[locale].todoLabel;
      const markers = document.querySelectorAll("[data-operator-todo]");
      expect(markers.length).toBe(operatorTodos(CONTACT_PAGE).length);
      for (const marker of markers)
        expect(marker.textContent?.startsWith(`【${label}: `)).toBe(true);
      const notice = screen.getByTestId("legal-draft-notice").textContent ?? "";
      expect(notice).toBe(LEGAL_CHROME_COPY[locale].draftNoticeTranslated);
      expect(notice).toContain(label);
      expect(notice).not.toContain("運営者が決定");
    },
  );

  it("the terms stay Japanese in English, and say so", () => {
    render(
      <LocaleProvider initial="en">
        <LegalPage document={TERMS} />
      </LocaleProvider>,
    );
    expect(screen.getByRole("article").getAttribute("lang")).toBe("ja");
    expect(screen.getByText(LEGAL_CHROME_COPY.en.japaneseOnly ?? "")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(TERMS.title);
    // A Japanese document keeps the Japanese marker, which the English notice explains.
    for (const marker of document.querySelectorAll("[data-operator-todo]")) {
      expect(marker.textContent).toMatch(/^【運営者が決定: .+】$/);
    }
    expect(screen.getByTestId("legal-draft-notice").textContent).toBe(
      LEGAL_CHROME_COPY.en.draftNotice,
    );
  });
});
