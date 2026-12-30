import { useEffect, useState } from 'react';
import type { Lowlight } from './sourceMap';

let cache: Lowlight | undefined;

/** Whether a fence names a language. Looks at each character once, however many blank lines there are. */
export const hasCodeBlock = (source: string) => /^[ \t]*(?:`{3}|~{3})\w/m.test(source);

/** Loads the highlighter the first time a document contains a fenced block. */
export function useLowlight(source: string): Lowlight | undefined {
  const [lowlight, setLowlight] = useState(cache);
  const needed = !cache && hasCodeBlock(source);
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
