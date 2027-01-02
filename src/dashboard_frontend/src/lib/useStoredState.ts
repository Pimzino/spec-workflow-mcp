import { useCallback, useEffect, useRef, useState } from 'react';

export function readStored<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

/** Returns false when storage is full or blocked. The page still works, it only forgets the value. */
export function writeStored(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function clearStored(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    // Blocked storage has nothing to remove
  }
}

/** State that survives a reload. Used for sort, filter and view choices. */
export function useStoredState<T>(key: string, fallback: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => readStored(key, fallback));
  const update = useCallback(
    (next: T) => {
      setValue(next);
      writeStored(key, next);
    },
    [key],
  );
  return [value, update];
}

/** Changes a value of useSharedState from outside. The browser only tells the other windows, so this one is told here. */
export function changeShared<T>(key: string, fallback: T, change: (newest: T) => T) {
  writeStored(key, change(readStored(key, fallback)));
  dispatchEvent(new StorageEvent('storage', { key }));
}

/** Like useStoredState, for a value that several windows change. Each change starts from the newest version. */
export function useSharedState<T>(key: string, fallback: T): [T, (change: (newest: T) => T) => void] {
  const [value, setValue] = useState<T>(() => readStored(key, fallback));
  // Without storage, this window's own version is the newest
  const unsaved = useRef<{ value: T } | null>(null);
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      // What could not be stored is newer than what is stored
      if (!unsaved.current && (e.key === key || e.key === null)) setValue(readStored(key, fallback));
    };
    addEventListener('storage', onStorage);
    return () => removeEventListener('storage', onStorage);
  }, [key, fallback]);
  const update = useCallback(
    (change: (newest: T) => T) => {
      const next = change(unsaved.current ? unsaved.current.value : readStored(key, fallback));
      unsaved.current = writeStored(key, next) ? null : { value: next };
      setValue(next);
    },
    [key, fallback],
  );
  return [value, update];
}
