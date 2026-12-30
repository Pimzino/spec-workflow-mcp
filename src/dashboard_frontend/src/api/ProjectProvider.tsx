import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { readStored, writeStored } from '../lib/useStoredState';
import { getJson } from './client';

export interface Project {
  projectId: string;
  projectName: string;
  projectPath: string;
  instances: { pid: number; registeredAt: string }[];
}

interface ProjectValue {
  projects: Project[];
  currentProject: Project | null;
  setCurrentProject: (projectId: string) => void;
  loading: boolean;
  /** A chosen project that is gone. `current` tells whether its last state is still on screen. */
  missing: { name: string; current: boolean } | null;
}

const STORAGE_KEY = 'spec-workflow-current-project';
const NAME_KEY = 'swm:project';
const POLL_MS = 5_000;
const ProjectContext = createContext<ProjectValue | undefined>(undefined);

export function ProjectProvider({ children }: { children: ReactNode }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [wanted, setWanted] = useState(() => localStorage.getItem(STORAGE_KEY));
  const [shown, setShown] = useState<Project | null>(null);

  useEffect(() => {
    const load = () =>
      getJson<Project[]>('/api/projects/list')
        .then((next) => setProjects((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next)))
        .catch(() => undefined) // the live connection already reports an unreachable server
        .finally(() => setLoading(false));
    void load();
    const timer = setInterval(() => document.visibilityState === 'visible' && void load(), POLL_MS);
    return () => clearInterval(timer);
  }, []);

  const setCurrentProject = useCallback((projectId: string) => {
    localStorage.setItem(STORAGE_KEY, projectId);
    setWanted(projectId);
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
    return { projects, currentProject, setCurrentProject, loading, missing };
  }, [projects, currentProject, setCurrentProject, loading, wanted, found, kept]);
  return <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>;
}

export function useProjects(): ProjectValue {
  const ctx = useContext(ProjectContext);
  if (!ctx) throw new Error('useProjects must be used within ProjectProvider');
  return ctx;
}
