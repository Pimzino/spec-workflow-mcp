import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type ParsedTask, type ProjectState, TASK_STATUSES, type TaskStatus } from '../../shared/protocol';
import { Empty, Icon, IconButton, Progress, SpecPicker } from '../ui';
import { send } from '../vscode';

export function Tasks({ state }: { state: ProjectState }) {
  const { t } = useTranslation();
  const { specs, selected } = state;
  const active = selected && !selected.archived ? selected : null;
  const tasks = active?.tasks ?? [];
  const isUnreadable = specs.find(({ name: spec }) => spec === active?.name)?.phases?.tasks?.status === 'unreadable';
  const done = tasks.filter((task) => task.status === 'completed').length;
  // What needs a person first, otherwise where the work is
  const focus = tasks.find((task) => task.status === 'blocked') ?? tasks.find((task) => task.status === 'in-progress');
  const list = useRef<HTMLUListElement>(null);
  const name = active?.name;
  useEffect(() => {
    list.current?.querySelector('[data-focus]')?.scrollIntoView({ block: 'center' });
  }, [name]);
  if (specs.length === 0) return <Empty title={t('tasks.none')}>{t('tasks.noneHint')}</Empty>;
  return (
    <>
      <div className="toolbar">
        <SpecPicker specs={specs} value={active?.name ?? ''} onChange={(spec) => send({ type: 'select', spec, archived: false })} />
      </div>
      {active && tasks.length === 0 && (isUnreadable ? <Empty title={t('review.unreadable')} /> : <Empty title={t('tasks.none')}>{t('tasks.noneHint')}</Empty>)}
      {active && tasks.length > 0 && (
        <>
          <div className="summary">
            <span>{t('phase.progress', { done, total: tasks.length })}</span>
            <Progress done={done} total={tasks.length} label={t('specs.columns.progress')} />
          </div>
          <ul ref={list} className="rows" key={active.name}>
            {tasks.map((task) => (
              <Task key={`${task.id}-${task.lineNumber}`} task={task} spec={active.name} focus={task === focus} />
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function Task({ task, spec, focus }: { task: ParsedTask; spec: string; focus: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const lists: [string, string[] | undefined, boolean?][] = [
    [t('tasks.implementation'), task.implementationDetails],
    [t('tasks.purpose'), task.purposes],
    [t('tasks.files'), task.files, true],
    [t('tasks.leverage'), task.leverage ? task.leverage.split(',').map((file) => file.trim()) : undefined, true],
    [t('phase.requirements'), task.requirements?.length ? [task.requirements.join(', ')] : undefined],
    [t('tasks.prompt'), task.prompt ? [task.prompt] : undefined],
  ];
  const details = lists.filter(([, items]) => items?.length);
  const status = t(`status.${task.status}`);
  return (
    <li data-focus={focus || undefined} className={task.status === 'in-progress' ? 'current' : undefined}>
      <button type="button" className="row" aria-expanded={open} disabled={details.length === 0} onClick={() => setOpen(!open)}>
        <span className="name">
          {details.length > 0 && <Icon name={open ? 'chevron-down' : 'chevron-right'} />}
          <span>
            <span className="quiet">{task.id}</span> {task.description}
          </span>
        </span>
        {task.blockedReason && <span className="meta indented">{`${t('tasks.columns.reason')}: ${task.blockedReason}`}</span>}
      </button>
      <div className="task-bar">
        <span aria-hidden className={`dot ${task.status}`} />
        {/* Controlled by the file: after "Blocked" and Escape it shows the old status again */}
        <select aria-label={t('tasks.statusOf', { id: task.id, status })} value={task.status} onChange={(e) => send({ type: 'set-task-status', spec, task: task.id, status: e.target.value as TaskStatus })}>
          {TASK_STATUSES.map((value) => (
            <option key={value} value={value}>
              {t(`status.${value}`)}
            </option>
          ))}
        </select>
        <IconButton icon="copy" label={`${t('tasks.copyPrompt')}: ${task.id}`} title={t('tasks.copyPrompt')} onClick={() => send({ type: 'copy-task-prompt', spec, archived: false, task: task.id })} />
      </div>
      {open && (
        <dl className="details">
          {details.map(([label, items, isCode]) => (
            <div key={label}>
              <dt>{label}</dt>
              {items!.map((item, i) => (
                <dd key={i}>{isCode ? <code>{item}</code> : <bdi>{item}</bdi>}</dd>
              ))}
            </div>
          ))}
        </dl>
      )}
    </li>
  );
}
