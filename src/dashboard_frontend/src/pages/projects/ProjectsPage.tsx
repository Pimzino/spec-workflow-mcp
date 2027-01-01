import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { EllipsisHorizontalIcon } from '@heroicons/react/24/outline';
import { useMay } from '../../api/AuthProvider';
import { getJson } from '../../api/client';
import { projectState, useProjects, type Project } from '../../api/ProjectProvider';
import type { ProjectSummary } from '../../api/types';
import { Page, PageHeader } from '../../app/Page';
import { cn } from '../../lib/cn';
import { DataTable, FILL } from '../../table/DataTable';
import { NoResults, Toolbar } from '../../table/Toolbar';
import { useTable, type Column } from '../../table/useTable';
import { useNotifications } from '../../notifications/NotificationProvider';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { IconButton } from '../../ui/IconButton';
import { Menu } from '../../ui/Menu';
import { ProjectStateText } from '../../ui/ProjectStateText';
import { Badge, StatusDot } from '../../ui/StatusBadge';
import { Time } from '../../ui/Time';

type Row = Project & Partial<ProjectSummary>;
const rowId = (p: Row) => p.projectId;

function RemoveDialog({ project, onClose }: { project: Row | null; onClose: () => void }) {
  const { t } = useTranslation();
  const { removeProject } = useProjects();
  const { toast } = useNotifications();
  const [busy, setBusy] = useState(false);
  const remove = async () => {
    if (!project) return;
    setBusy(true);
    const result = await removeProject(project.projectId);
    setBusy(false);
    onClose();
    if (!result.ok) toast({ tone: 'error', message: t('projects.removeFailed', { name: project.projectName }), detail: result.error });
  };
  return (
    <Dialog
      open={project !== null}
      onClose={onClose}
      title={t('projects.removeTitle', { name: project?.projectName })}
      description={t('projects.removeBody')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('ui.cancel')}
          </Button>
          <Button variant="danger" loading={busy} onClick={() => void remove()}>
            {t('projects.remove')}
          </Button>
        </>
      }
    />
  );
}

/** Every project this dashboard knows. The top level of the breadcrumb. */
export default function ProjectsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const isAdmin = useMay('admin');
  const { projects, currentProject, setCurrentProject } = useProjects();
  const [removing, setRemoving] = useState<Row | null>(null);
  const [summaries, setSummaries] = useState<ProjectSummary[]>([]);
  useEffect(() => {
    let live = true;
    // The list is useful without the numbers, so a failure leaves them empty
    getJson<ProjectSummary[]>('/api/projects/summary').then((next) => live && setSummaries(next), () => undefined);
    return () => {
      live = false;
    };
  }, [projects]);

  const rows = useMemo<Row[]>(() => projects.map((p) => ({ ...p, ...summaries.find((s) => s.projectId === p.projectId) })), [projects, summaries]);
  const columns = useMemo<Column<Row>[]>(() => {
    const open = (p: Row) => {
      setCurrentProject(p.projectId);
      navigate('/');
    };
    return [
      {
        id: 'name',
        header: t('projects.columns.name'),
        phone: true,
        sort: (p) => p.projectName,
        className: 'whitespace-nowrap max-md:py-2 max-md:whitespace-normal',
        cell: (p) => (
          <>
            <span className="flex items-center gap-2.5">
              <button type="button" data-row-link onClick={() => open(p)} className={cn('text-start font-medium hover:underline', p.available === false && 'font-normal text-ink-3')}>
                {p.projectName}
              </button>
              {p.projectId === currentProject?.projectId && <Badge>{t('projects.currentBadge')}</Badge>}
            </span>
            <ProjectStateText project={p} className="mt-0.5 text-xs text-ink-3 md:hidden" />
          </>
        ),
      },
      { id: 'path', room: 'medium', header: t('projects.columns.path'), optional: true, sort: (p) => p.projectPath, className: `${FILL} font-mono text-xs text-ink-3`, cell: (p) => <bdi dir="ltr" title={p.projectPath}>{p.projectPath}</bdi> },
      { id: 'state', header: t('projects.columns.state'), optional: true, sort: (p) => ({ connected: 0, idle: 1, missing: 2 })[projectState(p)] - p.instances.length / 1000, cell: (p) => <ProjectStateText project={p} className="text-xs text-ink-2" /> },
      {
        id: 'reviews',
        header: t('projects.columns.reviews'),
        align: 'end',
        phone: true,
        sort: (p) => p.pendingReviews ?? 0,
        className: 'tabular',
        cell: (p) => (
          <span className="inline-flex items-center gap-2">
            {Boolean(p.pendingReviews) && p.available !== false && <StatusDot status="in-review" />}
            {p.available === false ? '—' : (p.pendingReviews ?? '—')}
          </span>
        ),
      },
      { id: 'specs', header: t('projects.columns.specs'), align: 'end', optional: true, sort: (p) => p.specs ?? 0, className: 'tabular', cell: (p) => (p.available === false ? '—' : (p.specs ?? '—')) },
      { id: 'activity', header: t('projects.columns.activity'), align: 'end', optional: true, sort: (p) => p.lastActivity ?? '', className: 'tabular text-ink-2', cell: (p) => (p.lastActivity ? <Time at={p.lastActivity} /> : '—') },
    ];
  }, [t, currentProject?.projectId, setCurrentProject, navigate]);
  const table = useTable({ name: 'projects', rows, rowId, columns, search: (p) => `${p.projectName} ${p.projectPath}`, defaultSort: '-activity' });
  const sum = (key: 'pendingReviews' | 'specs') => summaries.reduce((n, s) => n + s[key], 0);

  return (
    <Page>
      <PageHeader
        title={t('projects.title')}
        facts={t('projects.facts', { count: projects.length, agents: projects.reduce((n, p) => n + p.instances.length, 0), reviews: sum('pendingReviews'), specs: sum('specs') })}
      />
      <Toolbar table={table} searchLabel={t('projects.search')} />
      <DataTable
        label={t('projects.title')}
        columns={table.columns}
        rows={table.rows}
        rowId={rowId}
        rowMenu={isAdmin ? (p) => (
          <Menu
            label={p.projectName}
            placement="bottom-end"
            trigger={(props) => (
              <IconButton {...props} label={t('table.actionsFor', { name: p.projectName })}>
                <EllipsisHorizontalIcon />
              </IconButton>
            )}
            items={[{ id: 'remove', label: t('projects.remove'), danger: true, onSelect: () => setRemoving(p) }]}
          />
        ) : undefined}
        onOpen={(p) => {
          setCurrentProject(p.projectId);
          navigate('/');
        }}
        sort={table.sort}
        onSort={table.setSort}
        compact={table.compact}
        sticky
        empty={<NoResults table={table} />}
      />
      <RemoveDialog project={removing} onClose={() => setRemoving(null)} />
    </Page>
  );
}
