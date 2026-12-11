/**
 * Placeholder screen proving the toolchain works end to end.
 * The real landing page, design tokens and components arrive in I-05 / I-13.
 */
export function App() {
  return (
    <main
      style={{
        minHeight: "100dvh",
        display: "grid",
        placeItems: "center",
        background: "var(--color-background)",
        color: "var(--color-primary)",
        fontFamily: "system-ui, sans-serif",
        textAlign: "center",
      }}
    >
      <div>
        <img src="/assets/logo.svg" alt="chatpop" width={240} />
        <p>No names. Just vibes.</p>
      </div>
    </main>
  );
}
