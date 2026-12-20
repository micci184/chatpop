import { WAITING_COPY } from "../../src/client/features/matching/copy";
import { MATCH_ALERT_COPY } from "../../src/client/features/notify/copy";
import { MATCH_ALERT_STORAGE_KEY } from "../../src/client/features/notify/settings";
import { BRANDING } from "../../src/config/branding";
import { expect, test, type User } from "./fixtures";

// NOTIFY-01: a notification when a partner is found while the page is hidden, against `vite dev`. The browser's
// Notification API is replaced by a recorder (granted), and the page's visibility is set by the test.

async function withAlerts(user: User, hidden: boolean): Promise<void> {
  await user.context.addInitScript(
    ([key, isHidden]) => {
      localStorage.setItem(key as string, JSON.stringify({ v: 1, sound: false, notify: true }));
      const shown: { title: string; body: string | undefined }[] = [];
      (window as unknown as { __notifications: typeof shown }).__notifications = shown;
      class RecordingNotification {
        static permission = "granted";
        static requestPermission = async () => "granted";
        onclick = null;
        constructor(title: string, options?: NotificationOptions) {
          shown.push({ title, body: options?.body });
        }
        close() {}
      }
      Object.defineProperty(window, "Notification", { value: RecordingNotification });
      Object.defineProperty(document, "visibilityState", {
        get: () => (isHidden ? "hidden" : "visible"),
      });
    },
    [MATCH_ALERT_STORAGE_KEY, hidden] as const,
  );
}

const notifications = (user: User) =>
  user.page.evaluate(() => (window as unknown as { __notifications: unknown[] }).__notifications);

test("a hidden page gets one notification per match, with nothing about the partner", async ({
  newUser,
}) => {
  const a = await newUser("alice");
  const b = await newUser("bob");
  await withAlerts(a, true);
  await withAlerts(b, false);
  await a.start();
  await expect(a.heading()).toHaveText(WAITING_COPY.title);
  await b.start();
  await a.expectInChat();
  await b.expectInChat();

  await expect
    .poll(() => notifications(a))
    .toEqual([{ title: BRANDING.name, body: MATCH_ALERT_COPY.ja.notificationBody }]);
  // The visible side gets none.
  expect(await notifications(b)).toEqual([]);
  // Messages never notify.
  await b.send("e2e-alert-message");
  await expect(a.partnerBubble("e2e-alert-message")).toBeVisible();
  expect(await notifications(a)).toHaveLength(1);
});
