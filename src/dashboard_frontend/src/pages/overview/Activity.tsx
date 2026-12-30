import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { DocumentTextIcon, EyeIcon, QueueListIcon } from '@heroicons/react/24/outline';
import { useApi } from '../../api/ApiProvider';
import { useWsEvent } from '../../api/WebSocketProvider';
import { DOCS } from '../../api/phases';
import { useTime } from '../../lib/time';
import { List } from '../../ui/List';
import type { ImplementationLogEntry } from '../../types';

interface Event {
  key: string;
  at: string;
  icon: typeof EyeIcon;
  title: string;
  detail: string;
  href: string;
}

const SPECS_WITH_LOGS = 5;
const SHOWN = 8;

/** Logs of the specs that changed last. Asking every spec would cost one request each. */
function useRecentLogs() {
  const { specs, getImplementationLogs } = useApi();
  const [logs, setLogs] = useState<{ spec: string; entry: ImplementationLogEntry }[]>([]);
  const [version, setVersion] = useState(0);
  useWsEvent('implementation-log-update', () => setVersion((v) => v + 1));
  const names = specs
    .filter((s) => s.taskProgress?.completed)
    .sort((a, b) => (b.lastModified ?? '').localeCompare(a.lastModified ?? ''))
    .slice(0, SPECS_WITH_LOGS)
    .map((s) => s.name)
    .join('\n');

  useEffect(() => {
    let live = true;
    const load = (spec: string) =>
      getImplementationLogs(spec).then(
        ({ entries }) => entries.map((entry) => ({ spec, entry })),
        () => [], // the list is still useful without the logs of one spec
      );
    void Promise.all(names ? names.split('\n').map(load) : []).then((all) => live && setLogs(all.flat()));
    return () => {
      live = false;
    };
  }, [names, version, getImplementationLogs]);
  return logs;
}

export function Activity() {
  const { t } = useTranslation();
  const { specs, approvals } = useApi();
  const logs = useRecentLogs();
  const time = useTime();

  const events = useMemo<Event[]>(() => {
    const title = (name: string) => specs.find((s) => s.name === name)?.displayName ?? name;
    const documents = specs.flatMap((spec) =>
      DOCS.flatMap((doc) => {
        const at = spec.phases?.[doc]?.lastModified;
        if (!at) return [];
        return { key: `${spec.name}/${doc}`, at, icon: DocumentTextIcon, title: t('activity.updated', { doc: t(`phase.${doc}`) }), detail: spec.displayName, href: `/specs/${encodeURIComponent(spec.name)}/${doc}` };
      }),
    );
    const reviews = approvals.flatMap((a) =>
      a.createdAt ? { key: a.id, at: a.createdAt, icon: EyeIcon, title: t('activity.review'), detail: a.title, href: `/reviews/${encodeURIComponent(a.id)}` } : [],
    );
    const work = logs.map(({ spec, entry }) => ({
      key: entry.id,
      at: entry.timestamp,
      icon: QueueListIcon,
      title: t('activity.logged', { task: entry.taskId, spec: title(spec) }),
      detail: entry.summary,
      href: `/logs?spec=${encodeURIComponent(spec)}&task=${encodeURIComponent(entry.taskId)}`,
    }));
    return [...documents, ...reviews, ...work].sort((a, b) => b.at.localeCompare(a.at)).slice(0, SHOWN);
  }, [specs, approvals, logs, t]);

  return (
    <List>
      {events.map(({ key, at, icon: Icon, title, detail, href }) => (
        <li key={key}>
          <Link to={href} className="flex items-baseline gap-3 px-4 py-2.5 transition-colors duration-150 hover:bg-hover focus-visible:-outline-offset-2">
            <Icon className="size-4 shrink-0 translate-y-[3px] text-ink-3" aria-hidden />
            <span className="min-w-0 flex-1 sm:truncate">
              {title} <span className="text-ink-3">{detail}</span>
            </span>
            <time dateTime={at} title={time.absolute(at)} className="shrink-0 text-[0.8125rem] text-ink-3">
              {time.relative(at)}
            </time>
          </Link>
        </li>
      ))}
    </List>
  );
}
