/**
 * Screens of the chat flow, switched by the App shell (src/client/App.tsx) through in-memory
 * state on `/`. Lives outside App so the session state machine (I-18) can use it without
 * importing the component tree.
 *
 * Planned additions: ended and error screens (I-16) — add their names here and their entries in
 * App's `screens` map.
 */
export type ScreenName = "landing" | "waiting" | "chat";
