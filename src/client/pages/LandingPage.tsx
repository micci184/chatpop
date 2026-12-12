import { useId, useState } from "react";
import { BRANDING, documentTitle } from "../../config/branding";
import { Button, Logo, Swoosh } from "../components";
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
  "tap-target inline-flex items-center justify-center rounded-control px-2",
  "text-body text-muted underline-offset-4",
  "transition-colors ease-standard duration-fast hover:text-text hover:underline",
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
 * Top screen (docs/design-guidelines.md › Landing, docs/ui-reference.png): the wordmark and the
 * tagline centered, one lime paint stroke through the open space, then the start CTA and the consent line.
 * No online count (none is implemented). The usage rules are shown at the top of each conversation.
 */
export function LandingPage({ onStart, verification }: LandingPageProps) {
  // The human check runs after the CTA.
  const [started, setStarted] = useState(false);
  const consentId = useId();
  useDocumentTitle(documentTitle());

  return (
    <div className="relative isolate flex min-h-dvh flex-col overflow-hidden bg-background">
      <div className="mx-auto flex w-full max-w-content flex-1 flex-col pr-[max(1.5rem,env(safe-area-inset-right))] pl-[max(1.5rem,env(safe-area-inset-left))] pt-[max(5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] lg:pt-[max(4rem,env(safe-area-inset-top))]">
        <main className="flex flex-1 flex-col lg:justify-center">
          <header className="flex flex-col items-center gap-10 text-center sm:gap-12">
            <h1 className="m-0">
              <Logo width={220} className="w-48 sm:w-56" />
            </h1>
            <p className="font-display text-[2rem] leading-tight font-extrabold text-balance text-text [word-break:auto-phrase] sm:text-[2.5rem]">
              {BRANDING.taglineJa}
            </p>
          </header>

          {/* Open space: the paint stroke runs edge to edge through it (bleeding past the page
              padding), never behind text. */}
          <div className="relative min-h-36 flex-1 lg:h-56 lg:flex-none">
            <Swoosh className="absolute inset-y-6 -right-6 -left-6 h-[calc(100%-3rem)] w-[calc(100%+3rem)] lg:right-auto lg:left-[calc(50%-50vw)] lg:w-screen" />
          </div>

          <div className="flex flex-col items-center gap-3">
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
            <p
              id={consentId}
              className="text-center text-body text-balance text-muted [word-break:auto-phrase]"
            >
              {LANDING_COPY.consent}
            </p>
            {started && <HumanCheck {...verification} onVerified={onStart} />}
          </div>
        </main>

        <footer className="-mx-4 mt-4">
          <nav aria-label="サイト情報">
            <ul className="flex flex-wrap items-center justify-center">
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
