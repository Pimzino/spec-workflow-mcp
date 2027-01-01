import { useCallback, useEffect, useRef, useState } from 'react';
import { useApi } from '../../api/ApiProvider';
import { ApiError, getJson } from '../../api/client';
import { approvalDoc } from '../../api/phases';
import { useProjects } from '../../api/ProjectProvider';
import type { Approval, DocumentSnapshot } from '../../api/types';

interface Loaded {
  content: string;
  filePath?: string;
  version?: string;
  snapshots: DocumentSnapshot[];
}

export function useReview(id: string) {
  const { approvals, loaded, specs, steeringRevision, getApprovalContent, getApprovalSnapshots } = useApi();
  const approval = approvals.find((a) => a.id === id && a.status === 'pending');
  const [data, setData] = useState<Loaded>();
  const [error, setError] = useState<'missing' | 'unreadable' | 'refused' | 'failed'>();
  const [changed, setChanged] = useState(false);
  const shown = useRef<string>(undefined);
  // The file changed when its spec did, or when a steering file did. Then the text on screen must follow.
  const target = approval && approvalDoc(approval);
  const revision = specs.find((s) => s.name === (target?.spec ?? approval?.categoryName))?.lastModified ?? steeringRevision;
  const show = useCallback((next: Loaded) => {
    // A person who has begun to read must know that this is another text
    if (shown.current !== undefined && shown.current !== next.content) setChanged(true);
    shown.current = next.content;
    setData(next);
  }, []);

  const load = useCallback(async () => {
    try {
      const [file, snapshots] = await Promise.all([getApprovalContent(id), getApprovalSnapshots(id).catch(() => [])]);
      show({ ...file, snapshots });
      setError(undefined);
    } catch (e) {
      const status = e instanceof ApiError ? e.status : 0;
      // The text on screen can still be read. The server checks it when something is decided.
      if (status === 423 && shown.current !== undefined) return;
      setError(status === 423 ? 'unreadable' : status === 404 ? 'missing' : status === 415 ? 'refused' : 'failed');
    }
  }, [id, getApprovalContent, getApprovalSnapshots, show]);

  /** Compares the file with the text on screen, and shows it when it is another one. */
  const isCurrent = useCallback(async () => {
    const { content } = await getApprovalContent(id);
    if (content === shown.current) return true;
    await load();
    return false;
  }, [id, getApprovalContent, load]);

  useEffect(() => {
    void load();
  }, [load, revision]);

  const searching = useOtherProject(id, loaded && !approval && Boolean(error));
  return { approval, data, error: searching ? undefined : error, ready: loaded && Boolean(data), reload: load, isCurrent, changed, acceptChange: () => setChanged(false) };
}

/** A link from an MCP tool does not say which project it belongs to. Look in the others before giving up. */
function useOtherProject(id: string, enabled: boolean): boolean {
  const { projects, currentProject, setCurrentProject } = useProjects();
  const [searching, setSearching] = useState(true);
  const others = projects.filter((p) => p !== currentProject).map((p) => p.projectId).join('\n');
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void (async () => {
      for (const projectId of others ? others.split('\n') : []) {
        const list = await getJson<Approval[]>(`/api/projects/${encodeURIComponent(projectId)}/approvals`).catch(() => []);
        if (!live) return;
        if (list.some((a) => a.id === id)) return setCurrentProject(projectId);
      }
      if (live) setSearching(false);
    })();
    return () => {
      live = false;
    };
  }, [enabled, others, id, setCurrentProject]);
  return enabled && searching;
}
