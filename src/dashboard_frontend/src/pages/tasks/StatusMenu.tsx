import { useTranslation } from 'react-i18next';
import { ChevronDownIcon } from '@heroicons/react/16/solid';
import { useMay } from '../../api/AuthProvider';
import type { ProjectTask, TaskStatus } from '../../api/types';
import { Menu } from '../../ui/Menu';
import { StatusBadge, StatusDot } from '../../ui/StatusBadge';

export const TASK_STATUSES: TaskStatus[] = ['pending', 'in-progress', 'blocked', 'completed'];

/** The status of a task, and the way to change it. */
export function StatusMenu({ task, onChange }: { task: ProjectTask; onChange: (status: TaskStatus) => void }) {
  const { t } = useTranslation();
  if (!useMay('reviewer')) return <StatusBadge status={task.status} />;
  return (
    <Menu
      label={t('tasks.changeStatus')}
      trigger={(props) => (
        <button
          {...props}
          type="button"
          aria-label={t('tasks.statusOf', { id: task.id, status: t(`status.${task.status}`) })}
          className="inline-flex items-center gap-0.5 rounded-[4px] align-middle hover:bg-hover max-md:min-h-10"
        >
          <StatusBadge status={task.status} />
          <ChevronDownIcon className="size-4 text-ink-3" aria-hidden />
        </button>
      )}
      items={TASK_STATUSES.map((status) => ({
        id: status,
        label: t(`status.${status}`),
        icon: <StatusDot status={status} />,
        checked: status === task.status,
        onSelect: () => status !== task.status && onChange(status),
      }))}
    />
  );
}
