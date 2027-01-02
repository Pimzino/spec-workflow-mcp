import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { EllipsisHorizontalIcon } from '@heroicons/react/24/outline';
import { useApi } from '../../api/ApiProvider';
import { useMay } from '../../api/AuthProvider';
import { specStatus } from '../../api/phases';
import type { SpecSummary } from '../../api/types';
import { Page, PageHeader } from '../../app/Page';
import { DataTable } from '../../table/DataTable';
import { BulkBar, NoResults, Pager, Toolbar } from '../../table/Toolbar';
import { useTable, type Filter } from '../../table/useTable';
import { Button } from '../../ui/Button';
import { IconButton } from '../../ui/IconButton';
import { Menu } from '../../ui/Menu';
import { EmptyState, ErrorState, SkeletonRows } from '../../ui/states';
import type { Status } from '../../ui/StatusBadge';
import { Badge } from '../../ui/StatusBadge';
import { Tabs } from '../../ui/Tabs';
import { specHref, useSpecColumns } from './columns';
import { useArchive } from './useArchive';

const STATUSES: Status[] = ['unreadable', 'in-review', 'changes-requested', 'blocked', 'in-progress', 'draft', 'completed'];
const rowId = (s: SpecSummary) => s.name;

function SpecTable({ specs, archived }: { specs: SpecSummary[]; archived: boolean }) {
  const { t } = useTranslation();
  const { projectId, approvals } = useApi();
  const { archive, restore } = useArchive();
  const mayArchive = useMay('reviewer');
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const c = useSpecColumns(archived);
  const columns = useMemo(() => [c.name!, c.phases!, { ...c.current!, room: 'short' as const }, c.status!, c.requirements!, c.design!, c.tasks!, c.progress!, c.changed!, c.slug!], [c]);
  const filters = useMemo<Filter<SpecSummary>[]>(
    () => [
      {
        id: 'status',
        label: t('specs.columns.status'),
        value: (s) => specStatus(s, approvals),
        options: STATUSES.map((value) => ({ value, label: t(`status.${value}`) })),
      },
    ],
    [t, approvals],
  );
  const table = useTable({ name: 'specs', projectId, rows: specs, rowId, columns, filters, search: (s) => `${s.displayName} ${s.name}`, defaultSort: '-changed' });
  const selected = table.found.filter((s) => picked.has(s.name));
  const act = async (list: SpecSummary[]) => {
    await (archived ? restore(list) : archive(list));
    setPicked(new Set());
  };
  const action = t(archived ? 'specs.restore' : 'specs.archive');

  return (
    <>
      <Toolbar table={table} searchLabel={t('specs.search')} />
      <BulkBar count={selected.length} onClear={() => setPicked(new Set())}>
        <Button onClick={() => void act(selected)}>{action}</Button>
      </BulkBar>
      <DataTable
        label={t('nav.specs')}
        columns={table.columns}
        rows={table.rows}
        rowId={rowId}
        rowHref={(s) => specHref(s, archived)}
        testId={(s) => `spec-row-${s.name}`}
        selection={mayArchive ? { ids: new Set(selected.map(rowId)), change: setPicked, label: (id) => t('table.select', { name: id }) } : undefined}
        rowMenu={mayArchive ? (s) => (
          <Menu
            label={s.displayName}
            placement="bottom-end"
            trigger={(props) => (
              <IconButton {...props} label={t('table.actionsFor', { name: s.displayName })}>
                <EllipsisHorizontalIcon />
              </IconButton>
            )}
            items={[{ id: 'archive', label: action, onSelect: () => void act([s]) }]}
          />
        ) : undefined}
        sort={table.sort}
        onSort={table.setSort}
        compact={table.compact}
        sticky
        empty={<NoResults table={table} />}
        footer={<Pager table={table} />}
      />
    </>
  );
}

export default function SpecsPage() {
  const { t } = useTranslation();
  const { specs, archivedSpecs, approvals, loaded, error, reloadAll } = useApi();
  const [params, setParams] = useSearchParams();
  const archived = params.get('view') === 'archived';
  const list = archived ? archivedSpecs : specs;
  const count = (status: Status) => specs.filter((s) => specStatus(s, approvals) === status).length;

  return (
    <Page>
      <PageHeader
        title={t('nav.specs')}
        facts={loaded && t('specs.facts', { count: specs.length, progress: count('in-progress') + count('blocked'), review: count('in-review'), done: count('completed') })}
      />
      <Tabs
        idBase="specs"
        label={t('specs.views')}
        value={archived ? 'archived' : 'active'}
        onChange={(view) => setParams(view === 'archived' ? { view } : {})}
        items={[
          { id: 'active', label: t('specs.active'), after: <Badge>{specs.length}</Badge> },
          { id: 'archived', label: t('specs.archived'), after: <Badge>{archivedSpecs.length}</Badge> },
        ]}
        className="mb-4"
      />
      <div id="specs-panel" role="tabpanel" aria-labelledby={archived ? 'specs-archived' : 'specs-active'}>
        {!loaded && (error ? <ErrorState title={t('ui.loadFailed')} detail={error} onRetry={reloadAll} /> : <SkeletonRows rows={8} />)}
        {loaded && list.length > 0 && <SpecTable key={String(archived)} specs={list} archived={archived} />}
        {loaded && list.length === 0 &&
          (archived ? (
            <EmptyState title={t('specs.noArchived')} />
          ) : (
            <EmptyState title={t('specs.none')} command={t('overview.specPrompt')}>
              {t('overview.specPromptHint')}
            </EmptyState>
          ))}
      </div>
    </Page>
  );
}
