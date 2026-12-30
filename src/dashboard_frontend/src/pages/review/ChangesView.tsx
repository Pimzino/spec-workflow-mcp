import { lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import type { DocumentSnapshot } from '../../api/types';
import { useStoredState } from '../../lib/useStoredState';
import { useTime } from '../../lib/time';
import type { DiffLayout } from '../../diff/DiffView';
import { Select } from '../../ui/Field';
import { Skeleton } from '../../ui/states';
import { SegmentedControl } from '../../ui/Tabs';
import type { useVersions } from './versions';

const DiffView = lazy(() => import('../../diff/DiffView'));

export function ChangesView({ snapshots, versions }: { snapshots: DocumentSnapshot[]; versions: ReturnType<typeof useVersions> }) {
  const { t } = useTranslation();
  const time = useTime();
  const [layout, setLayout] = useStoredState<DiffLayout>('swm:review:diff', innerWidth < 1024 ? 'unified' : 'split');
  const options = snapshots.map((s) => (
    <option key={s.version} value={s.version}>
      {t('diff.version', { n: s.version })} · {t(`diff.trigger.${s.trigger}`)} · {time.relative(s.timestamp)}
    </option>
  ));

  return (
    <section aria-label={t('review.views.changes')} className="overflow-hidden rounded-panel bg-paper">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-4">
        <Select aria-label={t('diff.from')} value={versions.from} onChange={(e) => versions.setFrom(Number(e.target.value))} className="max-w-full">
          {options}
        </Select>
        <span className="text-ink-3">{t('diff.to')}</span>
        <Select
          aria-label={t('diff.toLabel')}
          value={versions.to}
          onChange={(e) => versions.setTo(e.target.value === 'current' ? 'current' : Number(e.target.value))}
          className="max-w-full"
        >
          <option value="current">{t('diff.current')}</option>
          {options}
        </Select>
        <SegmentedControl
          label={t('diff.layout')}
          value={layout}
          onChange={setLayout}
          items={[
            { id: 'split', label: t('diff.split') },
            { id: 'unified', label: t('diff.unified') },
          ]}
          className="ms-auto"
        />
      </div>
      <Suspense fallback={<Skeleton className="m-4 h-64" />}>
        <DiffView before={versions.before} after={versions.after} layout={layout} />
      </Suspense>
    </section>
  );
}
