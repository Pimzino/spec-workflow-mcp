import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useApi } from '../../api/ApiProvider';
import type { ActivityEvent } from '../../api/types';
import { useWsEvent } from '../../api/WebSocketProvider';
import type { Status } from '../../ui/StatusBadge';

/** The activity of the current project, kept fresh by the live updates. */
export function useActivity(limit?: number) {
  const { getActivity } = useApi();
  const [data, setData] = useState<{ total: number; events: ActivityEvent[] }>();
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
    return (e) => {
      switch (e.type) {
        case 'document-changed':
          return { key: `d${e.specName}${e.document}`, status: 'written', title: t('activity.updated', { doc: t(`phase.${e.document}`) }), subject: name(e.specName), href: `/specs/${seg(e.specName)}/${e.document}` };
        case 'review-requested':
          return { key: `r${e.approvalId}`, status: e.pending ? 'in-review' : 'written', title: t('activity.requested'), subject: e.title, href: `/reviews/${seg(e.approvalId)}` };
        case 'review-decided':
          return { key: `x${e.approvalId}`, status: e.status === 'needs-revision' ? 'changes-requested' : e.status === 'rejected' ? 'rejected' : 'approved', title: t(`activity.${e.status}`), subject: e.title, href: `/reviews/${seg(e.approvalId)}` };
        case 'task-logged':
          return { key: `l${e.logId}`, status: 'completed', title: t('activity.logged', { task: e.taskId }), subject: name(e.specName), href: `/logs?spec=${seg(e.specName)}&task=${seg(e.taskId)}` };
      }
    };
  }, [t, specs]);
}
