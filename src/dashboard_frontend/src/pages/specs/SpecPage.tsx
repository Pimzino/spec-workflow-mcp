import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { EllipsisHorizontalIcon, ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import { useApi } from '../../api/ApiProvider';
import { useMay } from '../../api/AuthProvider';
import { approvalDoc, currentDocument, DOCS, specStatus, specSteps } from '../../api/phases';
import type { DocName, DocumentVersion, StoredDocument } from '../../api/types';
import { Page, useDocumentTitle, useItemTitle } from '../../app/Page';
import { DocumentView, readable } from '../../editor/DocumentView';
import { keepAsking, mayLeave, useUnsaved } from '../../lib/unsaved';
import { ButtonLink } from '../../ui/Button';
import { IconButton } from '../../ui/IconButton';
import { Menu } from '../../ui/Menu';
import { EmptyState, ErrorState, SkeletonRows } from '../../ui/states';
import { Badge, StatusBadge, StatusDot } from '../../ui/StatusBadge';
import { Tabs } from '../../ui/Tabs';
import { Time } from '../../ui/Time';
import { ActivityTable } from '../activity/ActivityTable';
import { useActivity } from '../activity/useActivity';
import { LogsView } from '../logs/LogsView';
import { TasksView } from '../tasks/TasksView';
import { reviewHref } from '../reviews/columns';
import { SpecOverview } from './SpecOverview';
import { useArchive } from './useArchive';

type Tab = 'overview' | DocName | 'logs' | 'history';

function useDocuments(name: string, archived: boolean, revision?: string) {
  const { getAllSpecDocuments, getAllArchivedSpecDocuments } = useApi();
  const [documents, setDocuments] = useState<Record<string, StoredDocument>>();
  const [error, setError] = useState<string>();
  const load = useCallback(async () => {
    try {
      const next = await (archived ? getAllArchivedSpecDocuments : getAllSpecDocuments)(name);
      setDocuments(next);
      setError(undefined);
      return next;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return null;
    }
  }, [name, archived, getAllSpecDocuments, getAllArchivedSpecDocuments]);
  useEffect(() => {
    void load();
  }, [load, revision]);
  const replace = (doc: DocName, version: DocumentVersion) => setDocuments((prev) => ({ ...prev, [doc]: version }));
  return { documents, error, load, replace };
}

function History({ name }: { name: string }) {
  const { t } = useTranslation();
  const { data, error, refresh } = useActivity();
  const events = data?.events.filter((e) => e.specName === name);
  if (!events) return error ? <ErrorState title={t('ui.loadFailed')} detail={error} onRetry={refresh} /> : <SkeletonRows rows={8} />;
  return events.length ? <ActivityTable events={events} ofSpec /> : <EmptyState title={t('activity.none')} />;
}

/** Everything about one spec. The header and the tabs stay in place while the content scrolls. */
export default function SpecPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { name = '', tab } = useParams();
  const [params] = useSearchParams();
  const archived = params.get('archived') === 'true';
  const { specs, archivedSpecs, approvals, loaded, assetUrl, saveSpecDocument } = useApi();
  const { archive, restore } = useArchive();
  const mayArchive = useMay('reviewer');
  const listed = (archived ? archivedSpecs : specs).find((s) => s.name === name);
  // A folder can move or disappear for a moment. An editor with unsaved text stays on screen meanwhile.
  const unsaved = useUnsaved();
  const [last, setLast] = useState(listed);
  if (listed && listed !== last) setLast(listed);
  const spec = listed ?? (unsaved && last?.name === name ? last : undefined);
  const { documents, error, load, replace } = useDocuments(name, archived, spec?.lastModified);
  const resolveAsset = useCallback((path: string) => assetUrl(name, path, archived), [assetUrl, name, archived]);
  const title = spec?.displayName ?? name;
  useItemTitle(title);
  useDocumentTitle(title);

  if (!loaded) {
    return (
      <Page>
        <SkeletonRows rows={6} />
      </Page>
    );
  }
  if (!spec) {
    return (
      <Page>
        <ErrorState title={t('spec.notFound')} detail={name} />
        <ButtonLink to="/specs" className="mt-4">
          {t('spec.backToList')}
        </ButtonLink>
      </Page>
    );
  }

  const steps = specSteps(spec, approvals);
  // Without a tab in the address, open the document the work is at
  const tabs: Tab[] = archived ? ['overview', ...DOCS] : ['overview', ...DOCS, 'logs', 'history'];
  const active = tabs.find((id) => id === tab) ?? currentDocument(spec, approvals) ?? 'overview';
  const href = (id: Tab) => `/specs/${encodeURIComponent(name)}/${id}${archived ? '?archived=true' : ''}`;
  const reviewOf = (doc: string) => approvals.find((a) => approvalDoc(a)?.spec === name && approvalDoc(a)?.doc === doc);
  const review = archived ? undefined : (reviewOf(active) ?? DOCS.map(reviewOf).find(Boolean));

  const documentView = (doc: DocName) => (
    <DocumentView
      key={`${name}/${doc}`}
      label={t(`phase.${doc}`)}
      path={`.spec-workflow/${archived ? 'archive/' : ''}specs/${name}/${doc}.md`}
      document={documents && (documents[doc] ?? null)}
      onRetry={load}
      assetUrl={resolveAsset}
      note={archived ? <Badge>{t('spec.readOnly')}</Badge> : undefined}
      empty={() => (
        <EmptyState title={t('spec.missing', { doc: t(`phase.${doc}`) })} command={archived ? undefined : t('spec.prompt', { doc, name })}>
          {archived ? undefined : t('spec.missingHint')}
        </EmptyState>
      )}
      editing={
        archived
          ? undefined
          : {
              save: async (content, version) => {
                const result = await saveSpecDocument(name, doc, content, version);
                return result.status === 404 ? { ...result, error: t('spec.gone') } : result;
              },
              onSaved: (version) => replace(doc, version),
              reload: async () => readable((await load())?.[doc]),
            }
      }
    />
  );

  const label = t(archived ? 'specs.restore' : 'specs.archive');
  return (
    <div className="flex h-full flex-col">
      <header className="mx-auto w-full max-w-[105rem] shrink-0 px-4 pt-4 sm:px-6">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="text-xl font-semibold tracking-[-0.01em]">{title}</h1>
          <StatusBadge status={specStatus(spec, approvals)} />
          {archived && <Badge>{t('specs.archived')}</Badge>}
          <span className="flex-1" />
          {review && (
            <ButtonLink variant="primary" to={reviewHref(review)}>
              {t('spec.openReview')}
            </ButtonLink>
          )}
          {mayArchive && <Menu
            label={title}
            placement="bottom-end"
            trigger={(props) => (
              <IconButton {...props} label={t('table.actionsFor', { name: title })}>
                <EllipsisHorizontalIcon />
              </IconButton>
            )}
            items={[
              {
                id: 'archive',
                label,
                onSelect: async () => {
                  if (!(await mayLeave())) return;
                  if (await (archived ? restore([spec]) : archive([spec]))) navigate('/specs');
                  else keepAsking();
                },
              },
            ]}
          />}
        </div>
        <p className="tabular mt-0.5 mb-1.5 flex flex-wrap gap-x-4 text-ink-3">
          <span className="font-mono text-xs leading-5">{spec.name}</span>
          {spec.taskProgress && <span>{t('phase.progress', { done: spec.taskProgress.completed, total: spec.taskProgress.total })}</span>}
          {spec.lastModified && (
            <span>
              {t('specs.columns.changed')}: <Time at={spec.lastModified} />
            </span>
          )}
        </p>
        <Tabs<Tab>
          idBase="spec"
          label={t('spec.sections')}
          value={active}
          onChange={(id) => navigate(href(id))}
          items={tabs.map((id) => {
            const step = steps.find((s) => s.id === id);
            return { id, label: t(step ? `phase.${id}` : `spec.tabs.${id}`), after: step && <StatusDot status={step.status} /> };
          })}
        />
      </header>
      {!listed && (
        <p role="alert" className="flex shrink-0 items-center gap-2.5 border-y border-line bg-bad-soft px-4 py-2 sm:px-6">
          <ExclamationTriangleIcon className="size-4 shrink-0 text-bad" aria-hidden />
          {t('spec.gone')}
        </p>
      )}
      <div id="spec-panel" role="tabpanel" aria-labelledby={`spec-${active}`} className="min-h-0 flex-1 overflow-y-auto">
        {error && (
          <Page>
            <ErrorState title={t('ui.loadFailed')} detail={error} onRetry={() => void load()} />
          </Page>
        )}
        {(!error || unsaved) && active === 'tasks' && !archived &&
          (documents?.tasks === 'unreadable' && !unsaved ? <Page>{documentView('tasks')}</Page> : <TasksView key={name} specName={name} document={documentView('tasks')} />)}
        {!error && active === 'logs' && <LogsView key={name} specName={name} />}
        {(!error || unsaved) && (active === 'overview' || active === 'history' || active === 'requirements' || active === 'design' || (active === 'tasks' && archived)) && (
          <Page>
            {active === 'overview' && <SpecOverview spec={spec} archived={archived} hrefOf={href} />}
            {active === 'history' && <History name={name} />}
            {active !== 'overview' && active !== 'history' && documentView(active)}
          </Page>
        )}
      </div>
    </div>
  );
}
