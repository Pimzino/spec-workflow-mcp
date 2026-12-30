import { useEffect, useState } from 'react';
import type { Lowlight } from './sourceMap';

let cache: Lowlight | undefined;

/** Loads the highlighter the first time a document contains a fenced block. */
export function useLowlight(source: string): Lowlight | undefined {
  const [lowlight, setLowlight] = useState(cache);
  const needed = !cache && /^\s*(?:`{3}|~{3})\w/m.test(source);
  useEffect(() => {
    if (!needed) return;
    let live = true;
    void import('lowlight').then(({ common, createLowlight }) => {
      cache ??= createLowlight(common);
      if (live) setLowlight(cache);
    });
    return () => {
      live = false;
    };
  }, [needed]);
  return lowlight ?? cache;
}
