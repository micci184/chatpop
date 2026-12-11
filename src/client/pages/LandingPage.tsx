import { useId, useState } from "react";
import { BRANDING } from "../../config/branding";
import { Button, Card, Logo } from "../components";
import { LANDING_COPY } from "../features/landing/copy";
import { TwoBubbles } from "../features/landing/TwoBubbles";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { cx } from "../lib/cx";

export interface LandingPageProps {
  /**
   * Called when the user has consented and pressed the CTA. The page itself never connects to
   * the server: session creation, Turnstile and matching are wired by the shell (I-18, I-19).
   */
  onStart: () => void;
}

const linkClass = cx(
  "tap-target inline-flex items-center justify-center rounded-control px-3",
  "font-bold text-primary underline underline-offset-4",
  "transition-colors ease-standard duration-fast hover:bg-surface",
);

/** Top screen (plan §8.3): logo, bubble motif, copy, usage notice, consent and the start CTA. */
export function LandingPage({ onStart }: LandingPageProps) {
  const [agreed, setAgreed] = useState(false);
  const consentId = useId();
  const hintId = useId();
  useDocumentTitle(BRANDING.name);

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-content flex-col px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pt-[max(2rem,env(safe-area-inset-top))]">
      <main className="flex flex-1 flex-col items-center gap-4 text-center sm:gap-6">
        <header className="flex flex-col items-center gap-2 sm:gap-4">
          <h1 className="m-0">
            {/* Smaller on narrow phones so the CTA stays above the fold at 375×667. */}
            <Logo width={240} className="w-48 sm:w-60" />
          </h1>
          <TwoBubbles width={160} className="w-24 sm:w-40" />
          <p lang="en" className="font-display text-title font-extrabold text-primary">
            {BRANDING.tagline}
          </p>
          <p className="text-lead text-balance text-text [word-break:auto-phrase]">
            {BRANDING.taglineJa}
          </p>
        </header>

        <Card as="section" aria-labelledby={`${consentId}-title`} className="w-full text-left">
          <h2
            id={`${consentId}-title`}
            className="font-display text-lead font-extrabold text-primary"
          >
            {LANDING_COPY.noticeTitle}
          </h2>
          <ul className="mt-2 flex list-disc flex-col gap-1 pl-6 text-body text-pretty text-text marker:text-primary [word-break:auto-phrase]">
            {LANDING_COPY.notices.map((notice) => (
              <li key={notice}>{notice}</li>
            ))}
          </ul>

          <label
            htmlFor={consentId}
            className="mt-4 flex min-h-(--tap-target) cursor-pointer items-center gap-3 rounded-control bg-background/40 px-3 py-2 font-bold text-text"
          >
            <input
              id={consentId}
              type="checkbox"
              checked={agreed}
              aria-describedby={agreed ? undefined : hintId}
              onChange={(event) => setAgreed(event.target.checked)}
              className="size-6 shrink-0 cursor-pointer accent-primary"
            />
            <span>{LANDING_COPY.consentLabel}</span>
          </label>

          <Button
            size="lg"
            block
            className="mt-3"
            disabled={!agreed}
            aria-describedby={agreed ? undefined : hintId}
            onClick={onStart}
          >
            {LANDING_COPY.cta}
          </Button>
          {!agreed && (
            <p
              id={hintId}
              className="mt-2 text-center text-body text-balance text-muted [word-break:auto-phrase]"
            >
              {LANDING_COPY.consentRequiredHint}
            </p>
          )}
        </Card>
      </main>

      <footer className="mt-6 sm:mt-8">
        <nav aria-label="サイト情報">
          <ul className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
            <li>
              <a href="/terms" className={linkClass}>
                利用規約
              </a>
            </li>
            <li>
              <a href="/privacy" className={linkClass}>
                プライバシーポリシー
              </a>
            </li>
            <li>
              <a
                href={BRANDING.repositoryUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={linkClass}
              >
                ソースコード（GitHub）
                <span className="sr-only">（新しいタブで開きます）</span>
              </a>
            </li>
          </ul>
        </nav>
      </footer>
    </div>
  );
}
