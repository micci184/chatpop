import type { Reaction } from "../../../shared/types";
import type { Localized } from "../../i18n/locale";

/** Words for POP Reactions (plan §10). Reaction ids stay language-independent; only labels change. */
export interface ReactionCopy {
  /** Visible name of each reaction (tooltip). */
  names: Readonly<Record<Reaction, string>>;
  /** Accessible name of each button. */
  send: (name: string) => string;
  /** Accessible name of the button group. */
  group: string;
  /** Short reason shown while the buttons wait for the limit. */
  wait: string;
  /** Screen-reader announcement of a received reaction. */
  received: (name: string) => string;
  /** Chat-menu switch that shows or hides the partner's reactions. */
  showReceived: string;
  /** Visible state of that switch. */
  on: string;
  off: string;
}

const NAMES: Readonly<Record<Reaction, string>> = {
  good: "Good",
  heart: "Heart",
  laugh: "Laugh",
  celebrate: "Celebrate",
  pop: "POP",
};

export const REACTION_COPY: Localized<ReactionCopy> = {
  ja: {
    names: NAMES,
    send: (name) => `${name}を送る`,
    group: "リアクション",
    wait: "少し待つと送れます",
    received: (name) => `相手のリアクション: ${name}`,
    showReceived: "相手のリアクション",
    on: "オン",
    off: "オフ",
  },
  en: {
    names: NAMES,
    send: (name) => `Send ${name}`,
    group: "Reactions",
    wait: "Wait a moment to send another",
    received: (name) => `Partner reacted: ${name}`,
    showReceived: "Show partner's reactions",
    on: "On",
    off: "Off",
  },
};
