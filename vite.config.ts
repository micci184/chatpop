import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The Cloudflare plugin runs the Worker in workerd during `vite dev`,
// so the SPA and the API share one origin locally as they do in production.
export default defineConfig({
  plugins: [react(), tailwindcss(), cloudflare()],
});
