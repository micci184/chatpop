import { useEffect } from "react";

/**
 * Sets `document.title` while the calling screen is mounted and restores the previous title when
 * it unmounts (WCAG 2.4.2). Build titles with `documentTitle(screen)` (src/config/branding.ts): "<screen> | <name>".
 */
export function useDocumentTitle(title: string) {
  useEffect(() => {
    const previous = document.title;
    document.title = title;
    return () => {
      document.title = previous;
    };
  }, [title]);
}
