import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useApi } from '../../api/ApiProvider';
import { currentDocument, DOCS, specStatus, specSteps } from '../../api/phases';
import type { DocName, StoredDocument } from '../../api/types';
import { Page, useDocumentTitle, useItemTitle } from '../../app/Page';
import { Markdown } from '../../markdown/Markdown';
import { frame } from '../../ui/Panel';
import { EmptyState, ErrorState, SkeletonRows } from '../../ui/states';
import { StatusBadge, StatusDot } from '../../ui/StatusBadge';
import { Tabs } from '../../ui/Tabs';
import { Time } from '../../ui/Time';

/** Reads the documents of one spec. */
export default function SpecPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { name = '', tab } = useParams();
  const [params] = useSearchParams();
  const archived = params.get('archived') === 'true';
  const api = useApi();
  const spec = (archived ? api.archivedSpecs : api.specs).find((s) => s.name === name);
  const [documents, setDocuments] = useState<Record<string, StoredDocument>>();
  const { getAllSpecDocuments, getAllArchivedSpecDocuments, assetUrl } = api;
  const resolveAsset = useCallback((path: string) => assetUrl(name, path, archived), [assetUrl, name, archived]);
  const title = spec?.displayName ?? name;
  useItemTitle(title);
  useDocumentTitle(title);

  useEffect(() => {
    let live = true;
    (archived ? getAllArchivedSpecDocuments : getAllSpecDocuments)(name).then((d) => live && setDocuments(d), () => live && setDocuments({}));
    return () => {
      live = false;
    };
  }, [name, archived, spec?.lastModified, getAllSpecDocuments, getAllArchivedSpecDocuments]);

  if (!api.loaded) return <Page><SkeletonRows rows={6} /></Page>;
  if (!spec) return <Page><ErrorState title={t('spec.notFound')} detail={name} /></Page>;

  const steps = specSteps(spec, api.approvals);
  const active = DOCS.find((d) => d === tab) ?? currentDocument(spec, api.approvals) ?? 'requirements';
  const document = documents?.[active];
  const search = archived ? '?archived=true' : '';
  return (
    <Page>
      <header className="mb-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-xl font-semibold tracking-[-0.01em]">{title}</h1>
          <StatusBadge status={specStatus(spec, api.approvals)} />
        </div>
        <p className="tabular mt-0.5 flex flex-wrap gap-x-4 text-ink-3">
          <span className="font-mono text-xs leading-5">{spec.name}</span>
          {spec.taskProgress && <span>{t('phase.progress', { done: spec.taskProgress.completed, total: spec.taskProgress.total })}</span>}
          {spec.lastModified && <span>{t('specs.columns.changed')}: <Time at={spec.lastModified} /></span>}
        </p>
      </header>
      <Tabs<DocName>
        idBase="spec"
        label={t('spec.documents')}
        value={active}
        onChange={(doc) => navigate(`/specs/${encodeURIComponent(name)}/${doc}${search}`)}
        items={DOCS.map((id, i) => ({ id, label: t(`phase.${id}`), after: <StatusDot status={steps[i]!.status} /> }))}
        className="mb-4"
      />
      <div id="spec-panel" role="tabpanel" aria-labelledby={`spec-${active}`}>
        {documents === undefined && <SkeletonRows rows={6} />}
        {documents && !document && <EmptyState title={t('spec.missing', { doc: t(`phase.${active}`) })} />}
        {document && (
          <article className={`${frame} px-5 py-8 sm:px-10`}>
            <div className="doc mx-auto">
              <Markdown source={document.content} assetUrl={resolveAsset} />
            </div>
          </article>
        )}
      </div>
    </Page>
  );
}
