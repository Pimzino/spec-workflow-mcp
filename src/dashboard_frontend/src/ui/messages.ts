/** All messages. They move as one element, which keeps their timers and lets a dialog give the focus back to them. */
export const messages = document.createElement('div');

let regions: HTMLElement[] = [];
const moveToTop = () => {
  const top = regions.at(-1);
  if (top !== messages.parentElement) top?.append(messages);
};
/**
 * Each place for messages is a live region that is always there, because screen readers announce only what is added to it.
 * While a modal dialog is open, the browser makes everything outside it inert, so the messages move
 * into the dialog on top.
 */
export const showMessagesIn = (region: HTMLElement) => {
  if (!regions.includes(region)) regions.push(region);
  moveToTop();
};
export const takeMessagesFrom = (region: HTMLElement) => {
  regions = regions.filter((other) => other !== region);
  moveToTop();
};

/** At the end of the window, for the messages and what belongs below them. */
export const MESSAGES = 'pointer-events-none fixed end-4 z-40 w-[min(24rem,calc(100vw-2rem))]';
