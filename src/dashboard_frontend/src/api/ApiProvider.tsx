import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createClient, type Client } from './client';
import type { Approval, ProjectInfo, SpecSummary, SteeringStatus } from './types';
import { useWs, useWsEvent } from './WebSocketProvider';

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
}

const EMPTY: Data = { specs: [], archivedSpecs: [], approvals: [] };
const ApiContext = createContext<ApiValue | undefined>(undefined);

/** Keeps the old reference when nothing changed. The server repeats itself, and a new array re-renders every page. */
function merge(prev: Data, next: Partial<Data>): Data {
  const changed = Object.entries(next).filter(
    ([key, value]) => value !== undefined && JSON.stringify(prev[key as keyof Data]) !== JSON.stringify(value),
  );
  return changed.length ? { ...prev, ...Object.fromEntries(changed) } : prev;
}

/** Mount with key={projectId}: a new project starts from empty state. */
export function ApiProvider({ projectId, children }: { projectId: string; children: ReactNode }) {
  const { connected } = useWs();
  const client = useMemo(() => createClient(projectId), [projectId]);
  const [data, setData] = useState<Data>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string>();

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

  // Also runs after a reconnect: updates sent while the socket was down are lost otherwise.
  useEffect(() => {
    void reloadAll();
  }, [reloadAll, connected]);

  const update = useCallback((next: Partial<Data>) => setData((prev) => merge(prev, next)), []);
  useWsEvent<Pick<Data, 'specs' | 'archivedSpecs'>>('spec-update', update);
  useWsEvent<Approval[]>('approval-update', (approvals) => update({ approvals }));
  useWsEvent<SteeringStatus>('steering-update', (steeringDocuments) => update({ steeringDocuments }));

  const value = useMemo(
    () => ({ ...client, ...data, projectId, loaded, error, reloadAll }),
    [client, data, projectId, loaded, error, reloadAll],
  );
  return <ApiContext.Provider value={value}>{children}</ApiContext.Provider>;
}

export function useApi(): ApiValue {
  const ctx = useContext(ApiContext);
  if (!ctx) throw new Error('useApi must be used within ApiProvider');
  return ctx;
}
