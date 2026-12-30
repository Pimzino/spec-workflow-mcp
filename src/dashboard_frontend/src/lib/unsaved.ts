import { useSyncExternalStore } from 'react';

interface Guard {
  /** Asks whether the text may be dropped. */
  ask: () => Promise<boolean>;
  reset: () => void;
}

/** The editor that holds unsaved text, if there is one. Only one can be open at a time. */
let guard: Guard | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());

export function guardUnsaved(next: Guard): () => void {
  guard = next;
  tell();
  return () => {
    if (guard !== next) return;
    guard = null;
    tell();
  };
}

/** Call before anything that takes the editor off the screen without changing the page. */
export const mayLeave = (): Promise<boolean> => guard?.ask() ?? Promise.resolve(true);

/** Call when it stayed on the screen after all. */
export const keepAsking = (): void => guard?.reset();

export const useUnsaved = (): boolean =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => guard !== null,
  );
