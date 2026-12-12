import { useId, useState } from "react";
import { BRANDING, documentTitle } from "../../config/branding";
import { Blob, Button, Logo } from "../components";
import { LANDING_COPY } from "../features/landing/copy";
import { HumanCheck, type HumanCheckProps } from "../features/turnstile/HumanCheck";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { cx } from "../lib/cx";

export interface LandingPageProps {
  /**
   * Called once the user has pressed the CTA (which is the consent) and passed the human check, i.e. after
   * `POST /api/session` issued the session cookie (I-19). The WebSocket connection and matching are
   * wired by the shell (I-18).
   */
  onStart: () => void;
  /** Test seams for the human check (sitekey, session creation). */
  verification?: Omit<HumanCheckProps, "onVerified"> | undefined;
}

const linkClass = cx(
  "tap-target inline-flex items-center justify-center rounded-control px-3",
  "font-bold text-primary underline underline-offset-4",
  "transition-colors ease-standard duration-fast hover:bg-accent",
);

function ArrowIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      className="absolute right-6 size-6"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

/**
 * Top screen (docs/design-guidelines.md › Landing, docs/ui-reference.png): the wordmark, the tagline as
 * the headline, one lime blob in the open space, then the usage notes, the start CTA and the consent
 * line. No online count (none is implemented).
 */
export function LandingPage({ onStart, verification }: LandingPageProps) {
  // The human check runs after the CTA.
  const [started, setStarted] = useState(false);
  const consentId = useId();
  useDocumentTitle(documentTitle());

  return (
    <div className="relative isolate flex min-h-dvh flex-col overflow-hidden bg-background">
      {/* Wide screens: two large blobs at the edges, clear of the centered column. */}
      <Blob className="absolute -top-40 -right-40 -z-10 hidden w-[28rem] lg:block" />
      <Blob className="absolute -bottom-48 -left-44 -z-10 hidden w-[26rem] rotate-180 lg:block" />

      <div className="mx-auto flex w-full max-w-content flex-1 flex-col pr-[max(1.5rem,env(safe-area-inset-right))] pl-[max(1.5rem,env(safe-area-inset-left))] pt-[max(3rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] lg:pt-[max(5rem,env(safe-area-inset-top))]">
        <main className="flex flex-1 flex-col">
          <header className="flex flex-col gap-10 sm:gap-12">
            <h1 className="m-0">
              <Logo width={176} className="w-36 sm:w-44" />
            </h1>
            <p className="font-display text-[2.25rem] leading-tight font-extrabold text-balance text-text [word-break:auto-phrase] sm:text-[2.75rem]">
              {BRANDING.taglineJa}
            </p>
          </header>

          {/* Open space for the blob on phones and tablets. The blob is sized by this space's height,
              so on short screens it shrinks instead of running behind text. */}
          <div className="relative min-h-40 flex-1 lg:min-h-0 lg:flex-none lg:h-12">
            <Blob className="absolute inset-y-4 -right-20 h-[calc(100%-2rem)] max-h-80 w-auto sm:-right-28 lg:hidden" />
          </div>

          <section aria-labelledby={`${consentId}-title`} className="flex flex-col gap-2">
            <h2 id={`${consentId}-title`} className="text-body font-bold text-text">
              {LANDING_COPY.noticeTitle}
            </h2>
            <ul className="flex list-disc flex-col gap-1 pl-5 text-body text-pretty text-text marker:text-muted [word-break:auto-phrase]">
              {LANDING_COPY.notices.map((notice) => (
                <li key={notice}>{notice}</li>
              ))}
            </ul>
          </section>

          <div className="mt-6 flex flex-col items-center gap-2">
            {/* While the check runs the CTA stays focusable (aria-disabled), so keyboard focus is not lost. */}
            <Button
              size="lg"
              block
              className="relative aria-disabled:cursor-wait"
              aria-disabled={started || undefined}
              aria-describedby={consentId}
              onClick={() => setStarted(true)}
            >
              {LANDING_COPY.cta}
              <ArrowIcon />
            </Button>
            <p className="text-body text-muted">{LANDING_COPY.facts}</p>
            <p
              id={consentId}
              className="text-center text-body text-balance text-muted [word-break:auto-phrase]"
            >
              {LANDING_COPY.consent}
            </p>
            {started && <HumanCheck {...verification} onVerified={onStart} />}
          </div>
        </main>

        <footer className="mt-6">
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
                <a href="/contact" className={linkClass}>
                  お問い合わせ
                </a>
              </li>
            </ul>
          </nav>
        </footer>
      </div>
    </div>
  );
}
