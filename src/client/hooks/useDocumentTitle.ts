import { useEffect } from "react";

/**
 * Sets `document.title` while the calling screen is mounted and restores the previous title when
 * it unmounts (WCAG 2.4.2). Use "<screen> | chatpop" for anything but the landing page.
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
