import { useCallback, useEffect, useState } from 'react';
import { useApi } from '../../api/ApiProvider';
import { getJson } from '../../api/client';
import { useProjects } from '../../api/ProjectProvider';
import type { Approval, DocumentSnapshot } from '../../api/types';

interface Loaded {
  content: string;
  filePath?: string;
  snapshots: DocumentSnapshot[];
}

export function useReview(id: string) {
  const { approvals, loaded, specs, getApprovalContent, getApprovalSnapshots } = useApi();
  const approval = approvals.find((a) => a.id === id && a.status === 'pending');
  const [data, setData] = useState<Loaded>();
  const [error, setError] = useState<string>();
  // The file changed when its spec did. Then the text on screen must follow.
  const revision = specs.find((s) => s.name === approval?.categoryName)?.lastModified;

  const load = useCallback(async () => {
    try {
      const [file, snapshots] = await Promise.all([getApprovalContent(id), getApprovalSnapshots(id).catch(() => [])]);
      setData({ content: file.content, filePath: file.filePath, snapshots });
      setError(undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [id, getApprovalContent, getApprovalSnapshots]);

  useEffect(() => {
    void load();
  }, [load, revision]);

  const searching = useOtherProject(id, loaded && !approval && Boolean(error));
  return { approval, data, error: searching ? undefined : error, ready: loaded && Boolean(data), reload: load };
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
