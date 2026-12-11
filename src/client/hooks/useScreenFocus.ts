import { type RefObject, useEffect, useRef } from "react";

/**
 * Moves focus to the new screen's `<h1>` (or its `<main>` when it has none) whenever `screen`
 * changes, so keyboard and screen-reader users start at the top of the new screen instead of on
 * `<body>` or on a control that no longer exists. Focusing the heading makes screen readers read
 * it, which announces the screen change; no extra live region is used, so nothing is read twice.
 * The browser's own initial focus is kept on page load (the first render does nothing).
 *
 * Every flow screen therefore renders exactly one `<h1>`. The target gets `tabindex="-1"` so it
 * can take focus without entering the Tab order.
 */
export function useScreenFocus(container: RefObject<HTMLElement | null>, screen: string) {
  const previous = useRef(screen);
  useEffect(() => {
    if (previous.current === screen) return;
    previous.current = screen;
    const root = container.current;
    const target = root?.querySelector<HTMLElement>("h1") ?? root?.querySelector("main");
    if (!target) return;
    if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
    // The new screen starts at the top; focusing then keeps the heading in view.
    if (typeof window.scrollTo === "function") window.scrollTo(0, 0);
    target.focus();
  }, [container, screen]);
}
