/* chatpop — device theme before the first paint (THEME-01).
 *
 * A same-origin classic script in <head> (the CSP allows 'self'; no inline code): it reads the choice stored on
 * this device, resolves "device" with prefers-color-scheme, sets data-theme on <html> and the theme-color meta,
 * so the page never flashes the wrong theme. The app takes over from src/client/features/theme/preference.ts,
 * which must agree with this file: tests/unit/client/theme.test.ts runs both on the same stored values.
 */
(function () {
  var THEMES = ["acid-green", "dark", "sand", "mist"];
  var DEFAULT_THEME = "acid-green";
  var DEVICE_DARK = "dark";
  var choice = DEFAULT_THEME;
  try {
    var raw = window.localStorage.getItem("chatpop.theme");
    var value = raw === null ? null : JSON.parse(raw);
    if (
      value &&
      value.v === 1 &&
      (value.theme === "device" || THEMES.indexOf(value.theme) !== -1)
    ) {
      choice = value.theme;
    }
  } catch (error) {
    choice = DEFAULT_THEME;
  }
  var theme = choice;
  if (choice === "device") {
    var dark = false;
    try {
      dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    } catch (error) {
      dark = false;
    }
    theme = dark ? DEVICE_DARK : DEFAULT_THEME;
  }
  var root = document.documentElement;
  if (theme === DEFAULT_THEME) root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", theme);
  var meta = document.querySelector('meta[name="theme-color"]');
  var background = window.getComputedStyle(root).getPropertyValue("--color-background").trim();
  if (meta && background) meta.setAttribute("content", background);
})();
