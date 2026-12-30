import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { readStored, writeStored } from '../lib/useStoredState';
import { getJson, send } from './client';
import type { Result } from './types';

export interface Project {
  projectId: string;
  projectName: string;
  projectPath: string;
  /** The agents that are connected now. Empty when none is running. */
  instances: { pid: number; registeredAt: string }[];
  /** False when the folder is missing. Older servers do not send it. */
  available?: boolean;
}

export type ProjectState = 'connected' | 'idle' | 'missing';

export const projectState = ({ available, instances }: Project): ProjectState =>
  available === false ? 'missing' : instances.length ? 'connected' : 'idle';

interface ProjectValue {
  projects: Project[];
  /** Takes a fresh list from the live connection. */
  receiveProjects: (projects: Project[]) => void;
  currentProject: Project | null;
  setCurrentProject: (projectId: string) => void;
  /** Takes a project off the list. Its files stay where they are. */
  removeProject: (projectId: string) => Promise<Result>;
  loading: boolean;
  /** A chosen project that is gone. `current` tells whether its last state is still on screen. */
  missing: { name: string; current: boolean } | null;
}

const STORAGE_KEY = 'spec-workflow-current-project';
const NAME_KEY = 'swm:project';
/** The socket sends changes at once. This is only the safety net for when it is down. */
const POLL_MS = 30_000;
const ProjectContext = createContext<ProjectValue | undefined>(undefined);

export function ProjectProvider({ children }: { children: ReactNode }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [wanted, setWanted] = useState(() => localStorage.getItem(STORAGE_KEY));
  const [shown, setShown] = useState<Project | null>(null);

  const receiveProjects = useCallback(
    (next: Project[]) => setProjects((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next)),
    [],
  );

  // Without a project there is no live connection either, so ask more often
  const none = !loading && projects.length === 0;
  useEffect(() => {
    const load = () =>
      getJson<Project[]>('/api/projects/list')
        .then(receiveProjects)
        .catch(() => undefined) // the live connection already reports an unreachable server
        .finally(() => setLoading(false));
    void load();
    const timer = setInterval(() => document.visibilityState === 'visible' && void load(), none ? 5_000 : POLL_MS);
    return () => clearInterval(timer);
  }, [none, receiveProjects]);

  const setCurrentProject = useCallback((projectId: string) => {
    localStorage.setItem(STORAGE_KEY, projectId);
    setWanted(projectId);
  }, []);

  const removeProject = useCallback(async (projectId: string) => {
    const result = await send('DELETE', `/api/projects/${encodeURIComponent(projectId)}`);
    if (result.ok) {
      setProjects((prev) => prev.filter((p) => p.projectId !== projectId));
      // Removing the open project is a choice, so moving on to another one is expected
      setWanted((current) => (current === projectId ? null : current));
    }
    return result;
  }, []);

  // Never switch behind the user's back. A project that disappears stays on screen, and comes back by itself.
  const found = projects.find((p) => p.projectId === wanted);
  const kept = shown?.projectId === wanted ? shown : null;
  const currentProject = found ?? kept ?? projects[0] ?? null;
  if (found && found !== shown) setShown(found);
  useEffect(() => {
    if (found) writeStored(NAME_KEY, { id: found.projectId, name: found.projectName });
  }, [found]);
  // The first visit has no choice yet. Remember what is shown, so it is protected in the same way.
  useEffect(() => {
    if (!wanted && projects[0]) setCurrentProject(projects[0].projectId);
  }, [wanted, projects, setCurrentProject]);

  const value = useMemo(() => {
    const last = readStored<{ id: string; name: string } | null>(NAME_KEY, null);
    const name = kept?.projectName ?? (last && last.id === wanted ? last.name : null);
    const missing = !loading && wanted && !found && name ? { name, current: Boolean(kept) } : null;
    return { projects, receiveProjects, currentProject, setCurrentProject, removeProject, loading, missing };
  }, [projects, receiveProjects, currentProject, setCurrentProject, removeProject, loading, wanted, found, kept]);
  return <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>;
}

export function useProjects(): ProjectValue {
  const ctx = useContext(ProjectContext);
  if (!ctx) throw new Error('useProjects must be used within ProjectProvider');
  return ctx;
}
