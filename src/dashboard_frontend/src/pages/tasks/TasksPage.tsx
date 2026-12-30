import { useTranslation } from 'react-i18next';
import type { ProjectTask, TaskStatus } from '../../api/types';
import { PageHeader } from '../../app/Page';
import { TasksView } from './TasksView';

export function useTaskFacts() {
  const { t } = useTranslation();
  return (tasks: ProjectTask[] | undefined) => {
    const count = (status: TaskStatus) => tasks?.filter((task) => task.status === status).length ?? 0;
    return tasks && t('tasks.facts', { done: count('completed'), total: tasks.length, blocked: count('blocked') });
  };
}

/** The tasks of every active spec. */
export default function TasksPage() {
  const { t } = useTranslation();
  const facts = useTaskFacts();
  return <TasksView header={(tasks) => <PageHeader title={t('nav.tasks')} facts={facts(tasks)} />} />;
}
