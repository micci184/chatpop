import { BRANDING } from "../../config/branding";
import { Card, Logo } from "../components";
import { useDocumentTitle } from "../hooks/useDocumentTitle";

export interface LegalPlaceholderPageProps {
  title: string;
}

/**
 * PLACEHOLDER for the Terms of Use and Privacy Policy pages. The real texts, and when they are
 * published, are decided in I-31; until then this page only says the content is not available
 * yet. Do not add invented legal text here.
 */
export function LegalPlaceholderPage({ title }: LegalPlaceholderPageProps) {
  useDocumentTitle(`${title} | ${BRANDING.name}`);
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-content flex-col items-center gap-6 safe-px pt-[max(2rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      <header>
        <a href="/" className="tap-target block rounded-control">
          <Logo width={160} />
          <span className="sr-only">（トップへ戻る）</span>
        </a>
      </header>
      <main className="w-full">
        <Card as="article" className="flex flex-col gap-4">
          <h1 className="font-display text-title font-extrabold text-primary">{title}</h1>
          <p className="text-body text-text">
            この内容は準備中です。本文が決まり次第、このページに掲載します。
          </p>
          <p>
            <a
              href="/"
              className="tap-target inline-flex items-center font-bold text-primary underline underline-offset-4"
            >
              トップへ戻る
            </a>
          </p>
        </Card>
      </main>
    </div>
  );
}
