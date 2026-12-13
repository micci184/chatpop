import { useEffect, useState } from "react";
import { fetchOnline } from "./fetchOnline";

/** How often the count is refreshed while the page is visible (plan §6.2). */
export const ONLINE_REFRESH_MS = 60_000;

/**
 * The online count for the landing page (PRESENCE-02): fetched on mount and every `ONLINE_REFRESH_MS`
 * while the document is visible. Hidden tabs fetch nothing; becoming visible again fetches at once and
 * restarts the interval. `null` (show nothing) until a count arrives and whenever the latest fetch
 * failed or was stale: a failed refresh hides the line instead of keeping an old number.
 */
export function useOnlineCount(load: () => Promise<number | null> = fetchOnline): number | null {
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setInterval> | undefined;

    const refresh = () => {
      load().then(
        (value) => {
          if (active) setCount(value);
        },
        () => {
          if (active) setCount(null);
        },
      );
    };
    const stop = () => {
      if (timer !== undefined) clearInterval(timer);
      timer = undefined;
    };
    const start = () => {
      stop();
      refresh();
      timer = setInterval(refresh, ONLINE_REFRESH_MS);
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") stop();
      else start();
    };

    if (document.visibilityState !== "hidden") start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      active = false;
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [load]);

  return count;
}
