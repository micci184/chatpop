import { afterEach, beforeEach, vi } from "vitest";
import { resetInstallForTests } from "../../../src/client/features/install/installPrompt";
import { resetMatchAlertsForTests } from "../../../src/client/features/notify/alerts";
import { resetMatchAlertSettingsForTests } from "../../../src/client/features/notify/settings";
import { setBackupFetchForTests } from "../../../src/client/features/passport/backup";
import { resetPassportForTests } from "../../../src/client/features/passport/store";
import { resetThemeForTests } from "../../../src/client/features/theme/preference";
import { resetTranslationSettingsForTests } from "../../../src/client/features/translation/settings";
import { resetTranslatorForTests } from "../../../src/client/features/translation/translator";
import { API_PATHS } from "../../../src/shared/protocol";

// Component tests are written against the default Japanese copy. The display language now follows the
// browser's languages (I18N-01), and happy-dom reports English, so pin a Japanese browser here; tests
// of the detection itself pass their own language lists.
Object.defineProperty(globalThis.navigator, "languages", {
  configurable: true,
  get: () => ["ja-JP", "ja"],
});
Object.defineProperty(globalThis.navigator, "language", {
  configurable: true,
  get: () => "ja-JP",
});

// No real network in component tests (CLEAN-16, #199). `fetch` is replaced before every test: `GET /api/online`,
// which the top page asks for whenever it renders, answers 503 (the count stays hidden, as it does offline);
// any other request fails the test. A test that needs a response stubs `fetch` itself (`vi.stubGlobal`).
// Every module-level store and the browser storages are reset after each test, so no state leaks between tests.
const unexpectedRequests: string[] = [];

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  return input instanceof URL ? input.href : input.url;
}

const offlineFetch: typeof fetch = async (input) => {
  const url = requestUrl(input);
  if (new URL(url, globalThis.location.href).pathname === API_PATHS.online) {
    return new Response(null, { status: 503 });
  }
  unexpectedRequests.push(url);
  throw new TypeError(`Network is off in component tests: ${url}`);
};

beforeEach(() => {
  unexpectedRequests.length = 0;
  vi.stubGlobal("fetch", offlineFetch);
});

afterEach(() => {
  globalThis.localStorage.clear();
  globalThis.sessionStorage.clear();
  resetPassportForTests();
  setBackupFetchForTests(null);
  resetThemeForTests();
  resetTranslationSettingsForTests();
  resetTranslatorForTests();
  resetMatchAlertSettingsForTests();
  resetMatchAlertsForTests();
  resetInstallForTests();
  if (unexpectedRequests.length > 0) {
    const urls = unexpectedRequests.splice(0).join(", ");
    throw new Error(
      `Unexpected network request in a component test: ${urls}. Stub fetch in the test.`,
    );
  }
});
