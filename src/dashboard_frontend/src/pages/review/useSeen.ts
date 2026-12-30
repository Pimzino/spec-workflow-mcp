import { useEffect, useState, useSyncExternalStore } from 'react';

/** Longer than a double click, and short enough not to notice while reading. */
const SEEN_MS = 800;

const useVisible = () =>
  useSyncExternalStore(
    (listener) => {
      document.addEventListener('visibilitychange', listener);
      return () => document.removeEventListener('visibilitychange', listener);
    },
    () => document.visibilityState === 'visible',
  );

/** Whether exactly this text has been on screen for a moment. A new text starts from the beginning. */
export function useSeen(content: string | undefined): boolean {
  const visible = useVisible();
  const [seen, setSeen] = useState<string>();
  useEffect(() => {
    if (content === undefined || !visible) return;
    const timer = setTimeout(() => setSeen(content), SEEN_MS);
    return () => clearTimeout(timer);
  }, [content, visible]);
  return content !== undefined && seen === content;
}
