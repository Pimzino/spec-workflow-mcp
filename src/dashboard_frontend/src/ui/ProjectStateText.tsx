import { useTranslation } from 'react-i18next';
import { projectState, type Project } from '../api/ProjectProvider';
import { cn } from '../lib/cn';

const DOT = { connected: 'bg-ok', idle: 'border border-ink-3', missing: 'bg-bad' };

/** Whether an agent works on a project now. */
export function ProjectStateText({ project, className }: { project: Project; className?: string }) {
  const { t } = useTranslation();
  const state = projectState(project);
  return (
    <span title={project.instances.map((i) => `PID ${i.pid}`).join(', ') || undefined} className={cn('tabular inline-flex items-center gap-1.5 whitespace-nowrap', className)}>
      <span aria-hidden className={cn('size-1.75 shrink-0 rounded-full', DOT[state])} />
      {t(`projects.state.${state}`, { count: project.instances.length })}
    </span>
  );
}
