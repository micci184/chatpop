/**
 * Whether the partner's reactions are shown (#84). The operator decided not to store it
 * (docs/pop-reactions-plan.md §9): it lives in this module for as long as the page does, so it carries
 * over from one match to the next in the same tab and is back to "on" after the tab is closed or
 * reloaded. No `localStorage`, cookie or server state.
 */
let showReceived = true;

export function receivedReactionsShown(): boolean {
  return showReceived;
}

export function setReceivedReactionsShown(show: boolean): void {
  showReceived = show;
}
