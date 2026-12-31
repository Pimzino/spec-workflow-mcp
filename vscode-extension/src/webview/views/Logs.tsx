import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Discovery, DiscoveryDecision, ImplementationLogEntry, ProjectState } from '../../shared/protocol';
import { Ago, Empty, Icon, Long, SpecPicker } from '../ui';
import { send } from '../vscode';
import { Discoveries, DiscoveryMarks } from './Discoveries';

const SORTS = {
  newest: (a: ImplementationLogEntry, b: ImplementationLogEntry) => b.timestamp.localeCompare(a.timestamp),
  oldest: (a: ImplementationLogEntry, b: ImplementationLogEntry) => a.timestamp.localeCompare(b.timestamp),
  task: (a: ImplementationLogEntry, b: ImplementationLogEntry) => a.taskId.localeCompare(b.taskId, undefined, { numeric: true }),
  lines: (a: ImplementationLogEntry, b: ImplementationLogEntry) => b.statistics.linesAdded - a.statistics.linesAdded,
  files: (a: ImplementationLogEntry, b: ImplementationLogEntry) => b.statistics.filesChanged - a.statistics.filesChanged,
};

const FILTERS = {
  new: (entry: ImplementationLogEntry) => entry.discoveries?.some(({ decision }) => !decision),
  'plan-change': (entry: ImplementationLogEntry) => entry.discoveries?.some(({ decision }) => decision === 'plan-change'),
};

export function Logs({ state }: { state: ProjectState }) {
  const { t } = useTranslation();
  const { specs, selected } = state;
  const active = selected && !selected.archived ? selected : null;
  if (specs.length === 0) return <Empty title={t('logs.none')} />;
  const chosen = specs.find(({ name }) => name === active?.name);
  return (
    <>
      <div className="toolbar">
        <SpecPicker
          specs={specs}
          value={active?.name ?? ''}
          onChange={(spec) => send({ type: 'select', spec, archived: false })}
          title={chosen && (chosen.newDiscoveries ? `${chosen.displayName}: ${t('logs.discoveries.newCount', { count: chosen.newDiscoveries })}` : chosen.displayName)}
          nameOf={({ displayName, newDiscoveries }) => (newDiscoveries ? t('list.withNew', { name: displayName, amount: newDiscoveries }) : displayName)}
        />
      </div>
      {active && (active.logs.length ? <Entries key={active.name} spec={active.name} logs={active.logs} /> : <Empty title={t('logs.none')}>{`${t('logs.noneHint')} ${t('logs.prompt')}`}</Empty>)}
    </>
  );
}

function Entries({ spec, logs }: { spec: string; logs: ImplementationLogEntry[] }) {
  const { t, i18n } = useTranslation();
  const [query, setQuery] = useState('');
  const [task, setTask] = useState('');
  const [filter, setFilter] = useState<keyof typeof FILTERS | ''>('');
  // A log that no longer fits the filter because of a decision made here. It stays, so the list does not jump.
  const [kept, setKept] = useState<string[]>([]);
  const [sort, setSort] = useState<keyof typeof SORTS>('newest');
  const tasks = [...new Set(logs.map((entry) => entry.taskId))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const shown = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return logs
      .filter((entry) => !task || entry.taskId === task)
      .filter((entry) => !filter || kept.includes(entry.id) || FILTERS[filter](entry))
      .filter((entry) => {
        const text = words.length ? JSON.stringify(entry).toLowerCase() : '';
        return words.every((word) => text.includes(word));
      })
      .sort(SORTS[sort]);
  }, [logs, query, task, filter, kept, sort]);
  const decide = (log: string, { id, summary, affects, evidence, proposal }: Discovery, decision: DiscoveryDecision) => {
    setKept([...kept, log]);
    send({ type: 'decide-discovery', spec, log, discovery: id, decision, seen: { summary, affects, evidence, proposal } });
  };
  const sum = (key: 'linesAdded' | 'linesRemoved') => shown.reduce((total, entry) => total + entry.statistics[key], 0).toLocaleString(i18n.language);
  return (
    <>
      <div className="toolbar">
        <input type="search" placeholder={t('logs.search')} aria-label={t('logs.search')} value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <div className="toolbar">
        <select aria-label={t('logs.columns.task')} value={task} onChange={(e) => setTask(e.target.value)}>
          <option value="">{t('list.allTasks')}</option>
          {tasks.map((id) => (
            <option key={id} value={id}>
              {t('tasks.panelTitle', { id })}
            </option>
          ))}
        </select>
        <select aria-label={t('list.sort')} value={sort} onChange={(e) => setSort(e.target.value as keyof typeof SORTS)}>
          {Object.keys(SORTS).map((id) => (
            <option key={id} value={id}>
              {t(`list.sorts.${id}`)}
            </option>
          ))}
        </select>
        {(filter || logs.some((entry) => entry.discoveries?.length)) && (
          <select
            aria-label={t('logs.discoveries.title')}
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value as typeof filter);
              setKept([]);
            }}
          >
            <option value="">{t('list.allLogs')}</option>
            <option value="new">{t('list.newDiscoveries')}</option>
            <option value="plan-change">{t('logs.discoveries.decision.plan-change')}</option>
          </select>
        )}
      </div>
      <p className="summary quiet">{t('logs.facts', { count: shown.length, added: sum('linesAdded'), removed: sum('linesRemoved') })}</p>
      {shown.length === 0 && <Empty title={t('search.none')} />}
      <ul className="rows">
        {shown.map((entry) => (
          <Entry key={entry.id} entry={entry} onDecide={(discovery, decision) => decide(entry.id, discovery, decision)} />
        ))}
      </ul>
    </>
  );
}

/** Field names in the log files. The ones without a text of their own are the first line of an item. */
const FIELDS = ['purpose', 'location', 'requestFormat', 'responseFormat', 'props', 'exports', 'signature', 'methods', 'frontendComponent', 'backendEndpoint', 'dataFlow'];
const LABELS: Record<string, string> = {
  purpose: 'tasks.purpose',
  location: 'reviews.columns.file',
  requestFormat: 'logs.request',
  responseFormat: 'logs.response',
  props: 'logs.props',
  exports: 'logs.exports',
  signature: 'logs.signature',
  methods: 'logs.methods',
  frontendComponent: 'logs.component',
  backendEndpoint: 'logs.endpoint',
  dataFlow: 'logs.dataFlow',
};
const KINDS = { apiEndpoints: 'logs.endpoints', components: 'logs.components', functions: 'logs.functions', classes: 'logs.classes', integrations: 'logs.integrations' } as const;

function Entry({ entry, onDecide }: { entry: ImplementationLogEntry; onDecide: (discovery: Discovery, decision: DiscoveryDecision) => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const { linesAdded, linesRemoved, filesChanged } = entry.statistics;
  const files: [string, string[]][] = [
    [t('logs.created'), entry.filesCreated],
    [t('logs.modified'), entry.filesModified],
  ];
  const kinds = Object.keys(KINDS) as (keyof typeof KINDS)[];
  return (
    <li>
      <button type="button" className="row" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="name">
          <Icon name={open ? 'chevron-down' : 'chevron-right'} />
          <span>
            <bdi>{entry.summary}</bdi>
          </span>
        </span>
        <span className="meta indented">
          <span>{t('tasks.panelTitle', { id: entry.taskId })}</span>
          <bdi dir="ltr">
            +{linesAdded} −{linesRemoved}
          </bdi>
          <Ago at={entry.timestamp} />
          <DiscoveryMarks items={entry.discoveries} />
        </span>
      </button>
      {open && (
        <dl className="details">
          {entry.discoveries?.length ? <Discoveries items={entry.discoveries} onDecide={onDecide} /> : null}
          <div>
            <dt>{t('logs.columns.files')}</dt>
            <dd>{filesChanged}</dd>
          </div>
          {files
            .filter(([, list]) => list.length)
            .map(([label, list]) => (
              <div key={label}>
                <dt>{label}</dt>
                <Long items={list}>
                  {(file, i) => (
                    <dd key={i}>
                      <code>{file}</code>
                    </dd>
                  )}
                </Long>
              </div>
            ))}
          {kinds.map((kind) => {
            const items = (entry.artifacts?.[kind] ?? []) as Record<string, unknown>[];
            return (
              items.length > 0 && (
                <div key={kind}>
                  <dt>{t(KINDS[kind])}</dt>
                  <Long items={items}>
                    {(item, i) => (
                    <dd key={i} className="artifact">
                      <strong>{[item.method, item.path ?? item.name ?? item.description].filter(Boolean).join(' ')}</strong>
                      {FIELDS.filter((field) => item[field] && String(item[field])).map((field) => (
                        <span key={field}>
                          <span className="quiet">{t(LABELS[field]!)}:</span> <bdi>{Array.isArray(item[field]) ? item[field].join(', ') : String(item[field])}</bdi>
                        </span>
                      ))}
                    </dd>
                  )}
                  </Long>
                </div>
              )
            );
          })}
        </dl>
      )}
    </li>
  );
}
