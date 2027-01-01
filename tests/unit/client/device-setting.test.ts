import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  installKind,
  resetInstallForTests,
} from "../../../src/client/features/install/installPrompt";
import { readMatchAlertSettings } from "../../../src/client/features/notify/settings";
import { readPassport } from "../../../src/client/features/passport/store";
import { readResolvedTheme, readThemeChoice } from "../../../src/client/features/theme/preference";
import { readTranslationSettings } from "../../../src/client/features/translation/settings";
import { BROWSER_STORAGE } from "../../../src/client/lib/browserStorage";
import { createDeviceSetting, jsonRecord } from "../../../src/client/lib/deviceSetting";

// CLEAN-05: the one store behind every device setting kept in localStorage.

let counter = 0;
function counterSetting() {
  counter += 1;
  return createDeviceSetting<number>({
    key: `chatpop.test-${counter}`,
    fallback: 0,
    ...jsonRecord(
      z.object({ v: z.literal(1), n: z.number().int() }).transform(({ n }) => n),
      (n) => ({ v: 1, n }),
    ),
  });
}

function otherTab(key: string | null, newValue: string | null) {
  window.dispatchEvent(new StorageEvent("storage", { key, newValue }));
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("createDeviceSetting", () => {
  it("reads the fallback for missing, corrupt or unknown data", () => {
    const setting = counterSetting();
    for (const raw of [null, "", "{", "[]", "null", '{"v":2,"n":3}', '{"v":1,"n":"3"}']) {
      expect(setting.parse(raw)).toBe(0);
    }
    expect(setting.parse('{"v":1,"n":3}')).toBe(3);
    localStorage.setItem(setting.key, "not json");
    expect(setting.read()).toBe(0);
  });

  it("reads storage once, then keeps the value in memory", () => {
    const setting = counterSetting();
    localStorage.setItem(setting.key, '{"v":1,"n":4}');
    expect(setting.read()).toBe(4);
    localStorage.setItem(setting.key, '{"v":1,"n":5}');
    expect(setting.read()).toBe(4);
    setting.resetForTests();
    expect(setting.read()).toBe(5);
  });

  it("stores a new value in the same format and tells the subscribers", () => {
    const setting = counterSetting();
    const listener = vi.fn();
    const unsubscribe = setting.subscribe(listener);
    setting.set(7);
    expect(setting.read()).toBe(7);
    expect(localStorage.getItem(setting.key)).toBe('{"v":1,"n":7}');
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    setting.set(8);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("keeps the value for this page when storage cannot be used", () => {
    const setting = counterSetting();
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    expect(setting.read()).toBe(0);
    setting.set(9);
    expect(setting.read()).toBe(9);
  });

  it("clears back to the fallback and removes the key", () => {
    const setting = counterSetting();
    setting.set(2);
    const listener = vi.fn();
    setting.subscribe(listener);
    setting.clear();
    expect(setting.read()).toBe(0);
    expect(localStorage.getItem(setting.key)).toBeNull();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("follows a change made in another tab, and only for its own key", () => {
    const setting = counterSetting();
    setting.set(1);
    const listener = vi.fn();
    setting.subscribe(listener);
    otherTab("chatpop.someone-else", '{"v":1,"n":6}');
    expect(setting.read()).toBe(1);
    expect(listener).not.toHaveBeenCalled();
    otherTab(setting.key, '{"v":1,"n":6}');
    expect(setting.read()).toBe(6);
    otherTab(setting.key, "corrupt");
    expect(setting.read()).toBe(0);
    setting.set(3);
    // Another tab cleared the whole storage.
    otherTab(null, null);
    expect(setting.read()).toBe(0);
    expect(listener).toHaveBeenCalledTimes(4);
  });
});

describe("every device setting follows other tabs", () => {
  it("match alerts", () => {
    otherTab(BROWSER_STORAGE.matchAlerts.key, '{"v":1,"sound":true,"notify":false}');
    expect(readMatchAlertSettings()).toEqual({ sound: true, notify: false });
  });

  it("translation", () => {
    otherTab(BROWSER_STORAGE.translation.key, '{"v":1,"allow":false,"receive":true}');
    expect(readTranslationSettings()).toEqual({ allow: false, receive: true });
  });

  it("theme", () => {
    otherTab(BROWSER_STORAGE.theme.key, '{"v":1,"theme":"sand"}');
    expect(readThemeChoice()).toBe("sand");
    expect(readResolvedTheme()).toBe("sand");
    expect(document.documentElement.getAttribute("data-theme")).toBe("sand");
    otherTab(BROWSER_STORAGE.theme.key, null);
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
  });

  it("install hint", () => {
    const event = Object.assign(new Event("beforeinstallprompt"), {
      prompt: async () => {},
      userChoice: Promise.resolve({ outcome: "dismissed" as const }),
    });
    resetInstallForTests(event);
    expect(installKind()).toBe("prompt");
    otherTab(BROWSER_STORAGE.installHint.key, "dismissed");
    expect(installKind()).toBe("none");
  });

  it("POP Passport", () => {
    otherTab(
      BROWSER_STORAGE.passport.key,
      JSON.stringify({ v: 2, collect: true, shareCountry: false, stamps: {}, unseen: [] }),
    );
    expect(readPassport().collect).toBe(true);
  });
});
