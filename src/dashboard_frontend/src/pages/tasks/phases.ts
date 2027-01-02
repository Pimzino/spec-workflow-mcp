import { useEffect, useState } from 'react';
import { useApi } from '../../api/ApiProvider';

const TASK = /^\s*[-*]\s+\[[ x\-~]\]\s+(\d+(?:\.\d+)*)\s*\\?\.?\s/;

/** Which heading of tasks.md each task stands under. The title of the document is not a phase. */
export function phaseOfTasks(source: string): Map<string, string> {
  const phases = new Map<string, string>();
  let phase = '';
  for (const line of source.split(/\r?\n/)) {
    const heading = /^#{2,4}\s+(.+?)\s*#*$/.exec(line);
    if (heading) phase = heading[1]!;
    const id = TASK.exec(line)?.[1];
    if (id && phase) phases.set(id, phase);
  }
  return phases;
}

/** The phases of one spec, or an empty map while several specs are on screen. */
export function usePhases(specName: string | null, revision?: string): ReadonlyMap<string, string> {
  const { getAllSpecDocuments } = useApi();
  const [phases, setPhases] = useState<{ specName: string; map: Map<string, string> } | null>(null);
  useEffect(() => {
    if (!specName) return;
    let live = true;
    getAllSpecDocuments(specName).then(
      ({ tasks }) => live && setPhases({ specName, map: phaseOfTasks(typeof tasks === 'object' ? (tasks?.content ?? '') : '') }),
      () => undefined, // the list works without the headings
    );
    return () => {
      live = false;
    };
  }, [getAllSpecDocuments, specName, revision]);
  return phases && phases.specName === specName ? phases.map : EMPTY;
}

const EMPTY: ReadonlyMap<string, string> = new Map();
