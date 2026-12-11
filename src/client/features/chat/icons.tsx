/** Small decorative icons for the chat screen. Colors come from `currentColor`; always aria-hidden. */

interface IconProps {
  className?: string;
}

export function PartnerIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className={className}>
      <path
        fill="currentColor"
        d="M12 3.5c-4.97 0-9 3.36-9 7.5 0 2.2 1.14 4.18 2.96 5.55L5.2 20.1a.5.5 0 0 0 .7.56l4.03-1.9c.67.13 1.36.2 2.07.2 4.97 0 9-3.36 9-7.5s-4.03-7.5-9-7.5Z"
      />
      <circle cx="9" cy="11" r="1.25" className="fill-accent" />
      <circle cx="15" cy="11" r="1.25" className="fill-accent" />
    </svg>
  );
}

export function MoreIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className={className}>
      <circle cx="12" cy="5.5" r="2" fill="currentColor" />
      <circle cx="12" cy="12" r="2" fill="currentColor" />
      <circle cx="12" cy="18.5" r="2" fill="currentColor" />
    </svg>
  );
}

export function SendIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className={className}>
      <path
        fill="currentColor"
        d="M3.4 20.4 21 12.9a1 1 0 0 0 0-1.8L3.4 3.6a.9.9 0 0 0-1.25 1.04L4 11l8 1-8 1-1.85 6.36a.9.9 0 0 0 1.25 1.04Z"
      />
    </svg>
  );
}

export function ArrowDownIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className={className}>
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M12 5v14m-6-6 6 6 6-6"
      />
    </svg>
  );
}

export function AlertIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className={className}>
      <circle cx="12" cy="12" r="10" fill="currentColor" />
      <path
        fill="none"
        stroke="var(--color-on-primary)"
        strokeWidth="2.5"
        strokeLinecap="round"
        d="M12 7v6m0 4h.01"
      />
    </svg>
  );
}

export function FlagIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className={className}>
      <path
        fill="currentColor"
        d="M5 2.75a1 1 0 0 1 1 1V4h11.4a1 1 0 0 1 .85 1.53L16.2 9l2.05 3.47a1 1 0 0 1-.85 1.53H6v6.25a1 1 0 1 1-2 0V3.75a1 1 0 0 1 1-1Z"
      />
    </svg>
  );
}
