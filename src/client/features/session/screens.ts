/**
 * Screens of the chat flow, switched by the App shell (src/client/App.tsx) through in-memory
 * state on `/`. Lives outside App so the session state machine (I-18) can use it without
 * importing the component tree.
 *
 * `ended` (src/client/pages/EndedPage.tsx) and `error` (src/client/pages/ErrorPage.tsx) need data
 * from the connection (end reason, error kind) that only the session state machine (I-18) has, so
 * App still shows placeholders for them; review the real pages at `/?gallery=ended` and
 * `/?gallery=error`.
 */
export type ScreenName = "landing" | "waiting" | "chat" | "ended" | "error";
