import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useProjects } from '../api/ProjectProvider';
import { mayLeave } from '../lib/unsaved';
import { sectionOf } from './navigation';

/** Opens another project on the same kind of page, unless the person wants to keep unsaved text. */
export function useSwitchProject(): (projectId: string) => Promise<void> {
  const { setCurrentProject } = useProjects();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  return useCallback(
    async (projectId) => {
      if (!(await mayLeave())) return;
      setCurrentProject(projectId);
      // A review or spec of the old project does not exist in the new one
      navigate(sectionOf(pathname)?.path ?? '/');
    },
    [setCurrentProject, navigate, pathname],
  );
}
