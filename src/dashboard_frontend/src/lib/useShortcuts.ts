import { useEffect, useRef } from 'react';

const TYPING = 'input:not([type=checkbox], [type=radio], [type=range]), textarea, select, [contenteditable=true]';

/** Holding a key down only moves on. It never decides or opens something again and again. */
const REPEATS = new Set(['j', 'k', 'n', 'p']);

function isBusy(target: EventTarget | null) {
  if (document.querySelector('dialog[open], [popover]:popover-open:not(.tooltip)')) return true;
  return target instanceof Element && Boolean(target.closest(TYPING));
}

/**
 * Single-key shortcuts. A two-key entry such as "g r" is typed one after the other.
 * They stay quiet while someone types and while a dialog or menu is open.
 */
export function useShortcuts(shortcuts: Record<string, () => void>) {
  const latest = useRef(shortcuts);
  useEffect(() => {
    latest.current = shortcuts;
  });
  useEffect(() => {
    let prefix = '';
    let timer: number | undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || (e.repeat && !REPEATS.has(e.key)) || isBusy(e.target)) return;
      const keys = prefix ? `${prefix} ${e.key}` : e.key;
      prefix = '';
      const run = latest.current[keys];
      if (run) {
        e.preventDefault();
        run();
      } else if (Object.keys(latest.current).some((k) => k.startsWith(`${e.key} `))) {
        prefix = e.key;
        clearTimeout(timer);
        timer = window.setTimeout(() => (prefix = ''), 900);
      }
    };
    addEventListener('keydown', onKeyDown);
    return () => {
      removeEventListener('keydown', onKeyDown);
      clearTimeout(timer);
    };
  }, []);
}
