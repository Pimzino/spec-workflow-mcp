import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { PlusIcon } from '@heroicons/react/24/outline';
import { useApi } from '../../api/ApiProvider';
import type { StoredDocument } from '../../api/types';
import { Page, PageHeader } from '../../app/Page';
import { DocumentView } from '../../editor/DocumentView';
import { Button, ButtonLink } from '../../ui/Button';
import { EmptyState, ErrorState } from '../../ui/states';
import { StatusDot } from '../../ui/StatusBadge';
import { Tabs } from '../../ui/Tabs';
import { reviewHref } from '../reviews/columns';

const DOCUMENTS = ['product', 'tech', 'structure'] as const;
type SteeringDoc = (typeof DOCUMENTS)[number];

function SteeringDocument({ doc, exists }: { doc: SteeringDoc; /** Undefined until the list is here. */ exists?: boolean }) {
  const { t } = useTranslation();
  const { getSteeringDocument, saveSteeringDocument, steeringRevision, reloadAll } = useApi();
  const [document, setDocument] = useState<StoredDocument>();
  const [error, setError] = useState<string>();
  const load = useCallback(async () => {
    try {
      const next = await getSteeringDocument(doc);
      setDocument(next);
      setError(undefined);
      return next;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return null;
    }
  }, [getSteeringDocument, doc]);
  useEffect(() => {
    // A document that does not exist is answered as an empty one
    if (exists) void load();
    else if (exists === false) setDocument(null);
  }, [load, exists, steeringRevision]);

  const failed = error && <ErrorState title={t('ui.loadFailed')} detail={error} onRetry={() => void load()} />;
  // What is already there stays, with text that somebody is writing
  if (failed && document === undefined) return failed;
  return (
    <>
      {failed}
      <DocumentView
        label={t(`steering.${doc}.title`)}
        path={`.spec-workflow/steering/${doc}.md`}
        document={document}
        empty={(create) => (
          <EmptyState
            title={t('spec.missing', { doc: t(`steering.${doc}.title`) })}
            command={t('steering.prompt')}
            action={
              create && <Button icon={<PlusIcon className="size-4" />} onClick={create}>
                {t('steering.create')}
              </Button>
            }
          >
            {t(`steering.${doc}.hint`)}
          </EmptyState>
        )}
        editing={{
          save: (content, version) => saveSteeringDocument(doc, content, version),
          onSaved: (version) => {
            setDocument(version);
            if (!exists) void reloadAll();
          },
          reload: load,
        }}
      />
    </>
  );
}

/** The three documents every agent reads before it starts. */
export default function SteeringPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { doc } = useParams();
  const { steeringDocuments, approvals } = useApi();
  const active = DOCUMENTS.find((id) => id === doc) ?? 'product';
  const exists = (id: SteeringDoc) => steeringDocuments && Boolean(steeringDocuments.documents[id]);
  const review = approvals.find((a) => a.category === 'steering' && new RegExp(`[\\\\/]${active}\\.md$`).test(a.filePath ?? ''));
  return (
    <Page>
      <PageHeader
        title={t('nav.steering')}
        facts={steeringDocuments && t('steering.facts', { done: DOCUMENTS.filter(exists).length, total: DOCUMENTS.length })}
        actions={
          review && (
            <ButtonLink variant="primary" to={reviewHref(review)}>
              {t('spec.openReview')}
            </ButtonLink>
          )
        }
      />
      <Tabs<SteeringDoc>
        idBase="steering"
        label={t('nav.steering')}
        value={active}
        onChange={(id) => navigate(`/steering/${id}`)}
        items={DOCUMENTS.map((id) => ({ id, label: t(`steering.${id}.title`), after: <StatusDot status={exists(id) ? 'written' : 'missing'} /> }))}
        className="mb-4"
      />
      <div id="steering-panel" role="tabpanel" aria-labelledby={`steering-${active}`}>
        <SteeringDocument key={active} doc={active} exists={exists(active)} />
      </div>
    </Page>
  );
}
