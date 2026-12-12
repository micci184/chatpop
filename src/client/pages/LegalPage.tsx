import { Fragment } from "react";
import { documentTitle } from "../../config/branding";
import { Card, Logo } from "../components";
import { LEGAL_DOCUMENTS } from "../features/legal/content";
import { type LegalDocument, operatorTodos, type Text } from "../features/legal/document";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { cx } from "../lib/cx";

export interface LegalPageProps {
  document: LegalDocument;
}

/** Shown while any part of the document still waits for the operator (docs/legal-review.md). */
export const DRAFT_NOTICE =
  "この文書は草案です。【運営者が決定】の部分は、運営者が法務の確認をしたうえで決めます。確定するまで、内容は変わることがあります。";

const linkClass = cx(
  "tap-target inline-flex items-center rounded-control px-2",
  "font-bold text-primary underline underline-offset-4",
  "transition-colors ease-standard duration-fast hover:bg-surface",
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
            className="font-bold text-primary"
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
  useDocumentTitle(documentTitle(doc.title));
  const draft = operatorTodos(doc).length > 0;
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-content flex-col items-center gap-6 safe-px pt-[max(2rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      <header>
        <a href="/" className="tap-target block rounded-control">
          <Logo width={160} />
          <span className="sr-only">（トップへ戻る）</span>
        </a>
      </header>
      <main className="w-full">
        <Card as="article" className="flex flex-col gap-4 text-body text-text">
          <h1 className="font-display text-title font-extrabold text-primary">{doc.title}</h1>
          {draft && (
            <p className="font-bold text-primary" data-testid="legal-draft-notice">
              {DRAFT_NOTICE}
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
                className="mt-2 mb-2 font-display text-lead font-extrabold text-text"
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
        </Card>
      </main>
      <footer>
        <nav aria-label="サイト情報">
          <ul className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
            {LEGAL_DOCUMENTS.filter((other) => other.path !== doc.path).map((other) => (
              <li key={other.path}>
                <a href={other.path} className={linkClass}>
                  {other.title}
                </a>
              </li>
            ))}
            <li>
              <a href="/" className={linkClass}>
                トップへ戻る
              </a>
            </li>
          </ul>
        </nav>
      </footer>
    </div>
  );
}
