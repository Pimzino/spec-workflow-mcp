import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CheckIcon, ChevronUpDownIcon } from '@heroicons/react/24/outline';
import { projectState, useProjects } from '../api/ProjectProvider';
import { SearchInput } from '../ui/Field';
import { cn } from '../lib/cn';
import { mayLeave } from '../lib/unsaved';
import { Popover } from '../ui/Popover';
import { ProjectStateText } from '../ui/ProjectStateText';
import { sectionOf } from './navigation';

export function ProjectSwitcher({ collapsed }: { collapsed?: boolean }) {
  const { t } = useTranslation();
  const { projects, currentProject, setCurrentProject } = useProjects();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const shown = projects.filter((p) => `${p.projectName} ${p.projectPath}`.toLowerCase().includes(needle));

  return (
    <Popover
      label={t('projects.select')}
      testId="project-dropdown-menu"
      className="w-72 p-1.5"
      onOpen={(panel) => {
        setQuery('');
        panel.querySelector<HTMLElement>('input, [aria-current]')?.focus();
      }}
      trigger={(props) => (
        <button
          {...props}
          type="button"
          data-testid="project-dropdown-toggle"
          aria-label={t('projects.current', { name: currentProject?.projectName })}
          className={cn('touch flex h-10 w-full min-w-0 items-center gap-2 rounded-control px-2 text-start hover:bg-hover aria-expanded:bg-hover', collapsed && 'justify-center px-0')}
        >
          <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-[4px] bg-control text-xs font-medium uppercase">
            {currentProject?.projectName.slice(0, 2)}
          </span>
          {!collapsed && (
            <>
              <span className="min-w-0 flex-1 leading-4">
                <span className="block truncate font-medium">{currentProject?.projectName}</span>
                <span className="block truncate font-mono text-[0.6875rem] text-ink-3">
                  <bdi dir="ltr">{currentProject?.projectPath}</bdi>
                </span>
              </span>
              <ChevronUpDownIcon className="size-4 shrink-0 text-ink-3" />
            </>
          )}
        </button>
      )}
    >
      {(close) => (
        <>
          {projects.length > 6 && (
            <SearchInput
              data-testid="project-dropdown-search"
              aria-label={t('projects.search')}
              placeholder={t('projects.search')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="mb-1.5"
            />
          )}
          <ul>
            {shown.map((project) => {
              const current = project.projectId === currentProject?.projectId;
              return (
                <li key={project.projectId}>
                  <button
                    type="button"
                    data-testid={`project-dropdown-item-${project.projectId}`}
                    aria-current={current || undefined}
                    onClick={async () => {
                      close();
                      if (!(await mayLeave())) return;
                      setCurrentProject(project.projectId);
                      // A review or spec of the old project does not exist in the new one
                      navigate(sectionOf(pathname)?.path ?? '/');
                    }}
                    className="flex w-full items-center gap-2 rounded-control px-2.5 py-2 text-start hover:bg-hover"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{project.projectName}</span>
                      <span className="block truncate font-mono text-xs text-ink-3">
                        <bdi dir="ltr">{project.projectPath}</bdi>
                      </span>
                      {projectState(project) !== 'connected' && <ProjectStateText project={project} className="text-xs text-ink-3" />}
                    </span>
                    {current && <CheckIcon className="size-4 shrink-0" />}
                  </button>
                </li>
              );
            })}
            {shown.length === 0 && <li className="px-2.5 py-2 text-ink-3">{t('projects.noResults')}</li>}
          </ul>
          <Link to="/projects" onClick={close} className="mt-1 block rounded-control border-t border-line px-2.5 py-2 hover:bg-hover">
            {t('projects.all')}
          </Link>
        </>
      )}
    </Popover>
  );
}
