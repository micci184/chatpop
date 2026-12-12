/**
 * Screens of the chat flow, switched by the App shell (src/client/App.tsx) through in-memory
 * state on `/`: the `screen` of the client state machine (`FlowState` in ./flow.ts). Lives outside
 * App so the state machine can use it without importing the component tree.
 */
export type ScreenName = "landing" | "waiting" | "chat" | "ended" | "error";
