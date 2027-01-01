import { useState } from 'react';
import { DndContext, DragOverlay, MouseSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors } from '@dnd-kit/core';
import { useTranslation } from 'react-i18next';
import { useMay } from '../../api/AuthProvider';
import type { ProjectTask, TaskStatus } from '../../api/types';
import { cn } from '../../lib/cn';
import { RowLink } from '../../table/RowLink';
import { Badge, StatusDot } from '../../ui/StatusBadge';
import { StatusMenu, TASK_STATUSES } from './StatusMenu';
import { taskKey } from './useTasks';

const PER_COLUMN = 30;

interface Props {
  tasks: ProjectTask[];
  activeKey: string | null;
  /** Names the spec on each card. Leave out when all cards belong to one. */
  specTitle?: (task: ProjectTask) => string;
  href: (task: ProjectTask) => string;
  onStatus: (task: ProjectTask, status: TaskStatus) => void;
}

function CardBody({ task, specTitle, href, onStatus }: Omit<Props, 'tasks' | 'activeKey'> & { task: ProjectTask }) {
  return (
    <>
      <p className="flex gap-2">
        <span className="tabular shrink-0 font-mono text-xs leading-5 text-ink-3">{task.id}</span>
        <RowLink to={href(task)} draggable={false} className="line-clamp-3 min-w-0 break-words">
          {task.description}
        </RowLink>
      </p>
      {specTitle && <p className="mt-1 truncate text-xs text-ink-3">{specTitle(task)}</p>}
      {task.blockedReason && <p className="mt-1 line-clamp-2 text-xs text-ink-2">{task.blockedReason}</p>}
      <div className="mt-2">
        <StatusMenu task={task} onChange={(status) => onStatus(task, status)} />
      </div>
    </>
  );
}

const card = 'rounded-control border border-line bg-raised p-2.5';

function Card({ active, ...props }: Omit<Props, 'tasks' | 'activeKey'> & { task: ProjectTask; active: boolean }) {
  const mayMove = useMay('reviewer');
  const { listeners, setNodeRef, isDragging } = useDraggable({ id: taskKey(props.task), data: { task: props.task }, disabled: !mayMove });
  // Dragging is for the mouse and for touch. The status menu on the card does the same with the keyboard.
  return (
    <li ref={setNodeRef} {...listeners} data-testid={`task-card-${props.task.id}`} className={cn(card, mayMove && 'cursor-grab', active && 'border-ink', isDragging && 'opacity-40')}>
      <CardBody {...props} />
    </li>
  );
}

function Column({ status, tasks, activeKey, ...rest }: Props & { status: TaskStatus }) {
  const { t } = useTranslation();
  const { setNodeRef, isOver } = useDroppable({ id: status });
  const [all, setAll] = useState(false);
  const shown = all ? tasks : tasks.slice(0, PER_COLUMN);
  return (
    <section ref={setNodeRef} aria-label={t(`status.${status}`)} className={cn('flex w-72 shrink-0 flex-col rounded-panel border border-line bg-paper xl:w-auto xl:min-w-0 xl:flex-1', isOver && 'border-ink')}>
      <h2 className="flex items-center gap-2 px-3 py-2 font-medium">
        <StatusDot status={status} />
        {t(`status.${status}`)}
        <Badge>{tasks.length}</Badge>
      </h2>
      <ul className="min-h-24 flex-1 space-y-2 px-2 pb-2">
        {shown.map((task) => (
          <Card key={taskKey(task)} task={task} active={taskKey(task) === activeKey} {...rest} />
        ))}
        {tasks.length === 0 && <li className="px-1 text-xs text-ink-3">{t('tasks.none')}</li>}
        {shown.length < tasks.length && (
          <li>
            <button type="button" onClick={() => setAll(true)} className="touch w-full rounded-control py-1.5 text-xs text-ink-3 hover:bg-hover hover:text-ink">
              {t('tasks.showMore', { count: tasks.length - shown.length })}
            </button>
          </li>
        )}
      </ul>
    </section>
  );
}

/** Columns by status. */
export default function TaskBoard({ tasks, onStatus, ...rest }: Props) {
  const [dragged, setDragged] = useState<ProjectTask | null>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 6 } }),
  );
  return (
    <DndContext
      sensors={sensors}
      // Only the mouse and touch can drag here, so there is nothing to announce to a screen reader
      accessibility={{ announcements: { onDragStart: () => undefined, onDragOver: () => undefined, onDragEnd: () => undefined, onDragCancel: () => undefined }, screenReaderInstructions: { draggable: '' } }}
      onDragStart={({ active }) => setDragged(active.data.current?.task as ProjectTask)}
      onDragCancel={() => setDragged(null)}
      onDragEnd={({ over }) => {
        const status = over?.id as TaskStatus | undefined;
        if (dragged && status && status !== dragged.status) onStatus(dragged, status);
        setDragged(null);
      }}
    >
      <div className="flex items-start gap-3 overflow-x-auto pb-2">
        {TASK_STATUSES.map((status) => (
          <Column key={status} status={status} tasks={tasks.filter((task) => task.status === status)} onStatus={onStatus} {...rest} />
        ))}
      </div>
      <DragOverlay dropAnimation={null}>
        {dragged && (
          <div className={cn(card, 'cursor-grabbing shadow-float')}>
            <CardBody task={dragged} onStatus={onStatus} {...rest} />
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}
