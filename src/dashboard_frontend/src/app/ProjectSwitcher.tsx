import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckIcon, ChevronUpDownIcon } from '@heroicons/react/24/outline';
import { useProjects } from '../api/ProjectProvider';
import { SearchInput } from '../ui/Field';
import { Popover } from '../ui/Popover';

export function ProjectSwitcher() {
  const { t } = useTranslation();
  const { projects, currentProject, setCurrentProject } = useProjects();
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
          className="touch flex h-9 min-w-0 flex-1 items-center gap-2 rounded-control px-2.5 text-start hover:bg-hover aria-expanded:bg-hover"
        >
          <span className="flex-1 truncate font-medium">{currentProject?.projectName}</span>
          <ChevronUpDownIcon className="size-4 shrink-0 text-ink-3" />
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
                    title={project.instances.map((i) => `PID ${i.pid}`).join(', ') || undefined}
                    onClick={() => {
                      close();
                      setCurrentProject(project.projectId);
                    }}
                    className="flex w-full items-center gap-2 rounded-control px-2.5 py-2 text-start hover:bg-hover"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{project.projectName}</span>
                      <span className="block truncate font-mono text-xs text-ink-3">
                        <bdi dir="ltr">{project.projectPath}</bdi>
                      </span>
                    </span>
                    {current && <CheckIcon className="size-4 shrink-0" />}
                  </button>
                </li>
              );
            })}
            {shown.length === 0 && <li className="px-2.5 py-2 text-ink-3">{t('projects.noResults')}</li>}
          </ul>
        </>
      )}
    </Popover>
  );
}
