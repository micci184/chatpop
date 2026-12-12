// The draft service policies (I-31): placeholders stay visible and listed for the operator, the facts match
// the code, the pages render as plain text, and no sentence claims legal compliance.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import legalReview from "../../../docs/legal-review.md?raw";
import {
  CONTACT_PAGE,
  LEGAL_DOCUMENTS,
  PRIVACY,
  REPORT_TTL_DAYS,
  SESSION_COOKIE,
  SESSION_TTL_HOURS,
  TERMS,
} from "../../../src/client/features/legal/content";
import {
  type LegalDocument,
  operatorTodo,
  operatorTodos,
  p,
  plainText,
} from "../../../src/client/features/legal/document";
import { REPORT_REASON_LABELS } from "../../../src/client/features/safety/copy";
import { DRAFT_NOTICE, LegalPage } from "../../../src/client/pages/LegalPage";
import { LIMITS } from "../../../src/config/limits";
import { SESSION_COOKIE_NAME } from "../../../src/server/session/cookie";

afterEach(cleanup);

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
    expect(SESSION_TTL_HOURS * 60 * 60_000).toBe(LIMITS.sessionTtlMs);
    expect(privacy).toContain(SESSION_COOKIE);
    expect(privacy).toContain(`${SESSION_TTL_HOURS}時間で無効`);
  });

  it("states the report retention, block cap and every report reason", () => {
    expect(REPORT_TTL_DAYS * 24 * 60 * 60_000).toBe(LIMITS.reportTtlMs);
    expect(privacy).toContain(`${REPORT_TTL_DAYS}日後に自動削除`);
    expect(privacy).toContain(`最大${LIMITS.blockMaxPerSession}件`);
    for (const label of Object.values(REPORT_REASON_LABELS)) expect(privacy).toContain(label);
  });

  it("says message bodies are not stored, and names Cloudflare and Turnstile", () => {
    expect(privacy).toContain(
      "会話の本文: 相手に届けるためにサーバーのメモリ上で中継するだけで、保存もログへの記録もしません。",
    );
    expect(privacy).toContain("Cloudflare Turnstile");
    expect(privacy).toContain("利用者のIPアドレスは送りません");
    expect(privacy).toContain("エンドツーエンド暗号化ではありません");
    expect(terms).toContain(`最長${SESSION_TTL_HOURS}時間`);
  });

  it.each(LEGAL_DOCUMENTS.map((doc) => [doc.path, doc] as const))(
    "%s makes no claim of legal compliance",
    (_path, doc) => {
      // Placeholders may name laws; only the operator's final text may draw conclusions about them.
      const statements = plainText({ ...doc }).replace(/【運営者が決定: [^】]*】/g, "");
      expect(statements).not.toMatch(
        /適法|合法|法令を遵守|に準拠して(い|お)|法的に問題|届出(済|をして)|適用されません/,
      );
    },
  );

  it("keeps the contact page free of personal contact details until the operator adds them", () => {
    const contact = plainText(CONTACT_PAGE);
    expect(contact).not.toMatch(/@[\w-]+\.[a-z]{2,}|\b0\d{1,4}-\d{1,4}-\d{3,4}\b/);
    expect(operatorTodos(CONTACT_PAGE).map((todo) => todo.key)).toContain("contact-channel");
  });
});
