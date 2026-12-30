import { useEffect, useMemo, useState } from 'react';
import type { DocumentSnapshot } from '../../api/types';

/** The newest saved version that differs from the text on screen. That is what the reader saw last. */
export function lastDifferent(snapshots: DocumentSnapshot[], content: string): DocumentSnapshot | undefined {
  return snapshots.findLast((s) => s.content !== content);
}

/** The diff library loads only when there is an older version to compare with. */
export function useChangeCount(base: DocumentSnapshot | undefined, content: string) {
  const [count, setCount] = useState<{ added: number; removed: number }>();
  const before = base?.content;
  useEffect(() => {
    if (before === undefined) return setCount(undefined);
    let live = true;
    void import('../../diff/model').then(({ buildRows, countChanges }) => live && setCount(countChanges(buildRows(before, content))));
    return () => {
      live = false;
    };
  }, [before, content]);
  return count;
}

export function useVersions(snapshots: DocumentSnapshot[], content: string) {
  const base = useMemo(() => lastDifferent(snapshots, content), [snapshots, content]);
  const [from, setFrom] = useState<number>();
  const [to, setTo] = useState<number | 'current'>('current');
  const fromVersion = from ?? base?.version ?? snapshots.at(-1)?.version;
  const textOf = (version: number | 'current' | undefined) =>
    version === 'current' ? content : (snapshots.find((s) => s.version === version)?.content ?? '');
  return { base, from: fromVersion, to, setFrom, setTo, before: textOf(fromVersion), after: textOf(to) };
}
