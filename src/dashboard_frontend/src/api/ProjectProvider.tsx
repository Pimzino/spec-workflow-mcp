import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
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
}

const STORAGE_KEY = 'spec-workflow-current-project';
const POLL_MS = 5_000;
const ProjectContext = createContext<ProjectValue | undefined>(undefined);

export function ProjectProvider({ children }: { children: ReactNode }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [wanted, setWanted] = useState(() => localStorage.getItem(STORAGE_KEY));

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

  // A project that disappears for a moment must not lose the user's choice, so `wanted` is kept as is.
  const currentProject = projects.find((p) => p.projectId === wanted) ?? projects[0] ?? null;
  const value = useMemo(
    () => ({ projects, currentProject, setCurrentProject, loading }),
    [projects, currentProject, setCurrentProject, loading],
  );
  return <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>;
}

export function useProjects(): ProjectValue {
  const ctx = useContext(ProjectContext);
  if (!ctx) throw new Error('useProjects must be used within ProjectProvider');
  return ctx;
}
