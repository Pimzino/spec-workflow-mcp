import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useApi } from '../../api/ApiProvider';
import type { Activity, ActivityEvent } from '../../api/types';
import { useWsEvent } from '../../api/WebSocketProvider';
import type { Status } from '../../ui/StatusBadge';

/** The activity of the current project, kept fresh by the live updates. */
export function useActivity(limit?: number) {
  const { getActivity } = useApi();
  const [data, setData] = useState<Activity>();
  const [error, setError] = useState<string>();
  const [version, setVersion] = useState(0);
  const refresh = () => setVersion((v) => v + 1);
  useWsEvent('spec-update', refresh);
  useWsEvent('implementation-log-update', refresh);

  useEffect(() => {
    let live = true;
    // Several updates often arrive together
    const timer = setTimeout(
      () =>
        getActivity(limit).then(
          (next) => {
            if (!live) return;
            setData(next);
            setError(undefined);
          },
          (e: Error) => live && setError(e.message),
        ),
      version ? 1_000 : 0,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [getActivity, limit, version]);
  return { data, error, refresh };
}

export interface ActivityText {
  key: string;
  status: Status;
  title: string;
  subject: string;
  href: string;
}

/** Turns an event into words. */
export function useDescribe(): (event: ActivityEvent) => ActivityText {
  const { t } = useTranslation();
  const { specs } = useApi();
  return useMemo(() => {
    const titles = new Map(specs.map((s) => [s.name, s.displayName]));
    const name = (spec: string) => titles.get(spec) ?? spec;
    const seg = encodeURIComponent;
    const review = (e: Extract<ActivityEvent, { type: 'review-requested' | 'review-decided' }>) => ({
      // A file that somebody changed has an entry of its own, with the same time
      key: `${e.type}${e.approvalId}${e.at}${e.who === null}`,
      subject: e.title,
      href: !e.gone ? `/reviews/${seg(e.approvalId)}` : e.specName ? `/specs/${seg(e.specName)}` : '/steering',
    });
    return (e) => {
      switch (e.type) {
        case 'document-changed':
          return { key: `d${e.specName}${e.document}`, status: 'written', title: t('activity.updated', { doc: t(`phase.${e.document}`) }), subject: name(e.specName), href: `/specs/${seg(e.specName)}/${e.document}` };
        case 'review-requested':
          return { ...review(e), status: e.pending ? 'in-review' : 'written', title: t('activity.requested') };
        case 'review-decided':
          return { ...review(e), status: ({ 'needs-revision': 'changes-requested', rejected: 'rejected', approved: 'approved', pending: 'written', undone: 'written' } as const)[e.status], title: t(`activity.${e.status}`) };
        case 'task-logged':
          return { key: `l${e.logId}`, status: 'completed', title: t('activity.logged', { task: e.taskId }), subject: name(e.specName), href: `/logs?spec=${seg(e.specName)}&log=${seg(e.logId)}` };
      }
    };
  }, [t, specs]);
}
