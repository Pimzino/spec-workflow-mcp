import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createClient, type Client } from './client';
import type { Approval, ProjectInfo, SpecSummary, SteeringStatus } from './types';
import { sentenceCase } from '../lib/text';
import { useWsEvent } from './WebSocketProvider';

interface Data {
  specs: SpecSummary[];
  archivedSpecs: SpecSummary[];
  approvals: Approval[];
  info?: ProjectInfo;
  steeringDocuments?: SteeringStatus;
}

interface ApiValue extends Data, Client {
  projectId: string;
  /** False until the first answer, so pages can tell "loading" from "empty". */
  loaded: boolean;
  error?: string;
  reloadAll: () => Promise<void>;
  /** Goes up when a steering file changes. The list of files stays the same then. */
  steeringRevision: number;
}

const SOCKET_GRACE_MS = 1_500;
const EMPTY: Data = { specs: [], archivedSpecs: [], approvals: [] };
const ApiContext = createContext<ApiValue | undefined>(undefined);

/** The server writes Every Word With A Capital. Long names read better as a sentence. */
const named = (spec: SpecSummary): SpecSummary => ({ ...spec, displayName: sentenceCase(spec.name) });

/** Files are written by agents and by hand. One odd value must not break every page that shows a title. */
export function readable(approvals: Approval[]): Approval[] {
  const text = (value: unknown) => (typeof value === 'string' ? value : undefined);
  return approvals.flatMap((entry) => {
    const [id, filePath] = [text(entry?.id), text(entry?.filePath)];
    if (!id) return [];
    const title = text(entry.title) ?? filePath?.split(/[\\/]/).pop() ?? id;
    return [{ ...entry, id, filePath, title, createdAt: text(entry.createdAt), categoryName: text(entry.categoryName) }];
  });
}

/** Keeps the old reference when nothing changed. The server repeats itself, and a new array re-renders every page. */
function merge(prev: Data, update: Partial<Data>): Data {
  const next = { ...update, specs: update.specs?.map(named), archivedSpecs: update.archivedSpecs?.map(named), approvals: update.approvals && readable(update.approvals) };
  const changed = Object.entries(next).filter(
    ([key, value]) => value !== undefined && JSON.stringify(prev[key as keyof Data]) !== JSON.stringify(value),
  );
  return changed.length ? { ...prev, ...Object.fromEntries(changed) } : prev;
}

/** Mount with key={projectId}: a new project starts from empty state. */
export function ApiProvider({ projectId, children }: { projectId: string; children: ReactNode }) {
  const client = useMemo(() => createClient(projectId), [projectId]);
  const [data, setData] = useState<Data>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string>();
  const [steeringRevision, setSteeringRevision] = useState(0);

  const reloadAll = useCallback(async () => {
    try {
      const [specs, archivedSpecs, approvals, info] = await Promise.all([
        client.getSpecs(),
        client.getArchivedSpecs(),
        client.getApprovals(),
        client.getInfo(),
      ]);
      setData((prev) => merge(prev, { specs, archivedSpecs, approvals, info, steeringDocuments: info.steering }));
      setError(undefined);
      setLoaded(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [client]);

  const update = useCallback((next: Partial<Data>) => setData((prev) => merge(prev, next)), []);

  // The socket sends the full state on every connect, also after a reconnect. Ask over HTTP only when it stays silent.
  useWsEvent<Pick<Data, 'specs' | 'archivedSpecs' | 'approvals'>>('initial', (state) => {
    update(state);
    setError(undefined);
    setLoaded(true);
  });
  useEffect(() => {
    if (loaded) return;
    const timer = setTimeout(() => void reloadAll(), SOCKET_GRACE_MS);
    return () => clearTimeout(timer);
  }, [loaded, reloadAll]);
  useEffect(() => {
    client.getInfo().then(
      (info) => update({ info, steeringDocuments: info.steering }),
      () => undefined, // only the version and the steering list depend on it, and both are optional
    );
  }, [client, update]);

  useWsEvent<Pick<Data, 'specs' | 'archivedSpecs'>>('spec-update', update);
  useWsEvent<Approval[]>('approval-update', (approvals) => update({ approvals }));
  useWsEvent<SteeringStatus>('steering-update', (steeringDocuments) => {
    update({ steeringDocuments });
    setSteeringRevision((revision) => revision + 1);
  });

  const value = useMemo(
    () => ({ ...client, ...data, projectId, loaded, error, reloadAll, steeringRevision }),
    [client, data, projectId, loaded, error, reloadAll, steeringRevision],
  );
  return <ApiContext.Provider value={value}>{children}</ApiContext.Provider>;
}

export function useApi(): ApiValue {
  const ctx = useContext(ApiContext);
  if (!ctx) throw new Error('useApi must be used within ApiProvider');
  return ctx;
}
