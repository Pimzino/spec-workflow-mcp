import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useApi } from '../../api/ApiProvider';
import type { ProjectTask, TaskStatus, TaskStatusEvent } from '../../api/types';
import { useWsEvent } from '../../api/WebSocketProvider';
import { markOwnChange } from '../../lib/ownChanges';
import { useNotifications } from '../../notifications/NotificationProvider';

export const taskKey = (task: Pick<ProjectTask, 'specName' | 'id'>) => `${task.specName}/${task.id}`;

/** All tasks of the project. Live updates carry the new list of a spec. */
export function useTasks() {
  const { t } = useTranslation();
  const { projectId, getTasks, updateTaskStatus } = useApi();
  const { toast } = useNotifications();
  const [tasks, setTasks] = useState<ProjectTask[]>();
  const [error, setError] = useState<string>();
  /** Changes on their way to the server. An update that was sent before must not undo them on screen. */
  const pending = useRef(new Map<string, ProjectTask>());

  const underway = useRef(false);

  const load = useCallback(() => {
    underway.current = true;
    void getTasks().then(
      (next) => {
        setTasks(next.map((task) => pending.current.get(taskKey(task)) ?? task));
        setError(undefined);
      },
      (e: Error) => setError(e.message),
    ).finally(() => (underway.current = false));
  }, [getTasks]);
  useEffect(load, [load]);
  // Comes after a connection, and when live updates may have been lost. A request that is underway may be waiting
  // because there were too many, and brings the newest state when it is done.
  useWsEvent('initial', () => underway.current || load());

  useWsEvent<TaskStatusEvent>('task-status-update', ({ specName, taskList }) => {
    const fresh = taskList.map(({ id, description, status, blockedReason, files }) => {
      const task = { specName, id, description, status, blockedReason, files };
      return pending.current.get(taskKey(task)) ?? task;
    });
    setTasks((prev) => {
      if (!prev) return prev;
      const at = prev.findIndex((task) => task.specName === specName);
      const others = prev.filter((task) => task.specName !== specName);
      return at < 0 ? [...prev, ...fresh] : [...others.slice(0, at), ...fresh, ...others.slice(at)];
    });
  });

  const setStatus = useCallback(
    async (task: ProjectTask, status: TaskStatus, reason?: string) => {
      const key = taskKey(task);
      const next = { ...task, status, blockedReason: status === 'blocked' ? reason : undefined };
      const show = (value: ProjectTask) => setTasks((prev) => prev?.map((item) => (taskKey(item) === key ? value : item)));
      pending.current.set(key, next);
      markOwnChange(projectId, task.specName);
      show(next);
      const result = await updateTaskStatus(task.specName, task.id, status, reason);
      pending.current.delete(key);
      if (result.ok) return;
      show(task);
      toast({ tone: 'error', message: t('tasks.updateFailed', { id: task.id }), detail: result.error });
    },
    [projectId, updateTaskStatus, toast, t],
  );

  return { tasks, error, reload: load, setStatus };
}
