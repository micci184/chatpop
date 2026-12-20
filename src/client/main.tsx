import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
// Registers the `beforeinstallprompt` listener before React mounts (PWA-01).
import "./features/install/installPrompt";
import { watchTheme } from "./features/theme/preference";
import "./styles/index.css";

// THEME-01: /assets/theme-init.js set the theme before the first paint; keep it in step from here on.
watchTheme();

const root = document.getElementById("root");
if (!root) throw new Error("Root element #root not found");

// Dev-only component gallery at `/?gallery`. `import.meta.env.DEV` is statically false in
// production builds, so the gallery module is never bundled.
const Gallery =
  import.meta.env.DEV && new URLSearchParams(window.location.search).has("gallery")
    ? lazy(() => import("./dev/Gallery").then((m) => ({ default: m.Gallery })))
    : null;

createRoot(root).render(
  <StrictMode>
    {Gallery ? (
      <Suspense>
        <Gallery />
      </Suspense>
    ) : (
      <App />
    )}
  </StrictMode>,
);
