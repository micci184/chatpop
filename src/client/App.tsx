import { Logo } from "./components";

/**
 * Placeholder screen proving the toolchain works end to end.
 * The real landing page arrives in I-13.
 */
export function App() {
  return (
    <main className="grid min-h-dvh place-items-center bg-background px-4 text-center">
      <div className="flex flex-col items-center gap-4">
        <Logo width={240} />
        <p className="font-display text-lead font-extrabold text-primary">No names. Just vibes.</p>
      </div>
    </main>
  );
}
