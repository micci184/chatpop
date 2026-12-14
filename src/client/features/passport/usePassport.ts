import { useSyncExternalStore } from "react";
import { type PassportState, readPassport, subscribePassport } from "./store";

/**
 * The device's POP Passport collection, re-rendered on every change (PASS-02). `unseen` holds the countries
 * collected since the UI last showed them as new; call `markStampsSeen` once they are shown (PASS-04).
 */
export function usePassport(): PassportState {
  return useSyncExternalStore(subscribePassport, readPassport, readPassport);
}
