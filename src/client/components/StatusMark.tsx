import { cx } from "../lib/cx";

export interface StatusMarkProps {
  /** `bubble`: the brand speech bubble with its three lime burst lines; `alert`: the bubble with "!". */
  variant: "bubble" | "alert";
  className?: string;
}

/**
 * Decorative mark for the end and error screens, drawn from the favicon (public/assets/favicon.svg):
 * a charcoal speech bubble, with the logo's lime burst when the screen is not an error. Hidden from
 * assistive technology: the heading and body say what happened.
 */
export function StatusMark({ variant, className }: StatusMarkProps) {
  return (
    <svg viewBox="4 4 60 58" aria-hidden="true" focusable="false" className={cx("w-20", className)}>
      <path
        className="fill-primary"
        d="M29 19C15 19 7 27 7 37c0 6 3 10 6 13l-3 9 12-6c3 1 5 1 8 1 13 0 23-8 23-18S42 19 29 19Z"
      />
      {variant === "alert" ? (
        <path
          className="fill-background"
          d="M27 26h4l-.6 12h-2.8L27 26Zm2 14.5a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4Z"
        />
      ) : (
        <>
          <g className="fill-background">
            <circle cx="19" cy="36" r="3" />
            <circle cx="29" cy="36" r="3" />
            <circle cx="39" cy="36" r="3" />
          </g>
          <g className="stroke-brand" strokeWidth="5" strokeLinecap="round" fill="none">
            <path d="M40 15l5-9M49 19l9-5M53 27l8 1" />
          </g>
        </>
      )}
    </svg>
  );
}
