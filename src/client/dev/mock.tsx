import type { ReactNode } from "react";

/** The query value if it is one of `options`, otherwise `fallback`. */
export function pick<T extends string, F>(
  value: string | null,
  options: readonly T[],
  fallback: F,
): T | F {
  return options.find((option) => option === value) ?? fallback;
}

/** Collapsible mock-event panel with a short log, shared by the dev previews. */
export function MockPanel({ log, children }: { log: string[]; children: ReactNode }) {
  return (
    <details className="fixed top-2 right-2 z-10 max-w-80 rounded-card bg-surface p-3 text-text shadow-raised">
      <summary className="cursor-pointer font-display font-extrabold text-primary">
        Mock (dev)
      </summary>
      <div className="mt-3 flex flex-wrap gap-2">{children}</div>
      <ol className="mt-3 text-body text-muted">
        {log.map((line, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: append-only dev log
          <li key={i}>{line}</li>
        ))}
      </ol>
    </details>
  );
}
