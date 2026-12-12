import { Fragment } from "react";
import { documentTitle } from "../../config/branding";
import { Logo } from "../components";
import { LEGAL_DOCUMENTS } from "../features/legal/content";
import { type LegalDocument, operatorTodos, type Text } from "../features/legal/document";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { type Localized, useLocale } from "../i18n/locale";
import { cx } from "../lib/cx";

export interface LegalPageProps {
  document: LegalDocument;
}

/** Shown while any part of the document still waits for the operator (docs/legal-review.md). */
export const DRAFT_NOTICE =
  "この文書は草案です。【運営者が決定】の部分は、運営者が法務の確認をしたうえで決めます。確定するまで、内容は変わることがあります。";

interface LegalChromeCopy {
  draftNotice: string;
  /** Only in English: the documents themselves are Japanese only. */
  japaneseOnly: string | null;
  backToTopHidden: string;
  backToTop: string;
  footerNav: string;
  /** English document titles for the chrome; null keeps the documents' own titles. */
  titles: Record<LegalDocument["path"], string> | null;
}

/** The page chrome around a legal document. The document texts stay Japanese. */
export const LEGAL_CHROME_COPY: Localized<LegalChromeCopy> = {
  ja: {
    draftNotice: DRAFT_NOTICE,
    japaneseOnly: null,
    backToTopHidden: "（トップへ戻る）",
    backToTop: "トップへ戻る",
    footerNav: "サイト情報",
    titles: null,
  },
  en: {
    draftNotice:
      "This document is a draft. Parts marked “運営者が決定” (to be decided by the operator) will be settled after legal review. The content may change until then.",
    japaneseOnly: "This document is available in Japanese only.",
    backToTopHidden: "(back to top)",
    backToTop: "Back to top",
    footerNav: "Site information",
    titles: { "/terms": "Terms of Use", "/privacy": "Privacy Policy", "/contact": "Contact" },
  },
};

const linkClass = cx(
  "tap-target inline-flex items-center rounded-control px-2",
  "font-bold text-primary underline underline-offset-4",
  "transition-colors ease-standard duration-fast hover:bg-accent",
);

/** Plain text only: strings become text nodes, never HTML. */
function Inline({ text }: { text: Text }) {
  return (
    <>
      {text.map((inline, index) =>
        typeof inline === "string" ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: static text, order never changes
          <Fragment key={index}>{inline}</Fragment>
        ) : (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: static text, order never changes
            key={index}
            className="rounded-[4px] bg-brand px-1 font-bold text-on-brand"
            data-operator-todo={inline.key}
          >
            【運営者が決定: {inline.what}】
          </span>
        ),
      )}
    </>
  );
}

/**
 * Terms of use, privacy policy and contact page (I-31). The texts live in `features/legal/content.ts`
 * and are DRAFTS until the operator resolves every placeholder after legal review.
 */
export function LegalPage({ document: doc }: LegalPageProps) {
  const { locale } = useLocale();
  const copy = LEGAL_CHROME_COPY[locale];
  const titleOf = (d: LegalDocument) => copy.titles?.[d.path] ?? d.title;
  useDocumentTitle(documentTitle(titleOf(doc)));
  const draft = operatorTodos(doc).length > 0;
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-content flex-col gap-8 pt-[max(1.5rem,env(safe-area-inset-top))] pr-[max(1.5rem,env(safe-area-inset-right))] pb-[max(1.5rem,env(safe-area-inset-bottom))] pl-[max(1.5rem,env(safe-area-inset-left))]">
      <header>
        <a href="/" className="tap-target inline-block rounded-control">
          <Logo width={128} className="w-32" />
          <span className="sr-only">{copy.backToTopHidden}</span>
        </a>
      </header>
      <main className="w-full">
        {/* A plain article on the page: no card, hierarchy from type size and spacing. */}
        {/* The document text is Japanese in every display language. */}
        <article
          lang="ja"
          className="flex flex-col gap-4 text-body text-text [overflow-wrap:anywhere]"
        >
          {copy.japaneseOnly && (
            <p lang={locale} className="text-muted">
              {copy.japaneseOnly}
            </p>
          )}
          <h1 className="font-display text-[1.625rem] leading-tight font-extrabold text-balance sm:text-display text-text [word-break:auto-phrase]">
            {doc.title}
          </h1>
          {draft && (
            <p
              className="rounded-control bg-accent px-4 py-3 font-bold text-text"
              data-testid="legal-draft-notice"
              lang={locale}
            >
              {copy.draftNotice}
            </p>
          )}
          <p>
            <Inline text={doc.lead} />
          </p>
          <p className="text-muted">
            <Inline text={doc.updated} />
          </p>
          {doc.sections.map((section) => (
            <section key={section.id} id={section.id} aria-labelledby={`${section.id}-heading`}>
              <h2
                id={`${section.id}-heading`}
                className="mt-4 mb-2 font-display text-lead font-extrabold text-text"
              >
                {section.heading}
              </h2>
              <div className="flex flex-col gap-2">
                {section.blocks.map((block, index) =>
                  block.kind === "paragraph" ? (
                    // biome-ignore lint/suspicious/noArrayIndexKey: static text, order never changes
                    <p key={index} className="[word-break:auto-phrase]">
                      <Inline text={block.text} />
                    </p>
                  ) : (
                    // biome-ignore lint/suspicious/noArrayIndexKey: static text, order never changes
                    <ul key={index} className="flex list-disc flex-col gap-1 pl-6">
                      {block.items.map((item, itemIndex) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: static text, order never changes
                        <li key={itemIndex}>
                          <Inline text={item} />
                        </li>
                      ))}
                    </ul>
                  ),
                )}
              </div>
            </section>
          ))}
        </article>
      </main>
      <footer>
        <nav aria-label={copy.footerNav}>
          <ul className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
            {LEGAL_DOCUMENTS.filter((other) => other.path !== doc.path).map((other) => (
              <li key={other.path}>
                <a href={other.path} className={linkClass}>
                  {titleOf(other)}
                </a>
              </li>
            ))}
            <li>
              <a href="/" className={linkClass}>
                {copy.backToTop}
              </a>
            </li>
          </ul>
        </nav>
      </footer>
    </div>
  );
}
