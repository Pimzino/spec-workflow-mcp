import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ChatBubbleLeftRightIcon, PlusIcon, ViewColumnsIcon } from '@heroicons/react/24/outline';
import { useApi } from '../../api/ApiProvider';
import { useMay } from '../../api/AuthProvider';
import { approvalDoc, waitingReviews } from '../../api/phases';
import { Page, PageHeader, useDocumentTitle, useItemTitle } from '../../app/Page';
import { useMedia } from '../../lib/useMedia';
import { useShortcuts } from '../../lib/useShortcuts';
import { useStoredState } from '../../lib/useStoredState';
import type { SourceRange } from '../../markdown/sourceMap';
import { Button, ButtonLink } from '../../ui/Button';
import { Dialog, Drawer } from '../../ui/Dialog';
import { DiscardDialog } from '../../ui/DiscardDialog';
import { IconButton } from '../../ui/IconButton';
import { ErrorState, SkeletonRows } from '../../ui/states';
import { StatusBadge } from '../../ui/StatusBadge';
import { SegmentedControl } from '../../ui/Tabs';
import { ChangesView } from './ChangesView';
import { type Draft, find, NEW, reviewKey, select, toMarks, useComments } from './comments';
import { DecisionActions } from './DecisionActions';
import { Inspector } from './Inspector';
import { Composer, NoteCard } from './NoteCard';
import { ReviewDocument } from './ReviewDocument';
import { ReviewQueue } from './ReviewQueue';
import { useDecision } from './useDecision';
import { useReview } from './useReview';
import { useRememberVersion, useSeen } from './useSeen';
import { useChangeCount, useVersions } from './versions';

type View = 'document' | 'markdown' | 'side' | 'changes';
const isMarkdown = (path = '') => /\.(?:md|mdx|markdown)$/i.test(path);

export default function ReviewPage({ id }: { id: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { approvals, assetUrl, projectId } = useApi();
  const mayDecide = useMay('reviewer');
  const review = reviewKey(projectId, id);
  const { approval, data, error, ready, reload, isCurrent, changed, acceptChange } = useReview(id);
  const content = data?.content ?? '';
  const snapshots = data?.snapshots ?? [];
  const versions = useVersions(snapshots, content);
  const change = useChangeCount(versions.base, content);
  const { notes, unsent, drafts, setDraft, save, remove } = useComments(review, content);
  const seen = useSeen(ready ? content : undefined);
  useRememberVersion(review, data?.version, seen);
  const decision = useDecision({ approval, version: error ? undefined : data?.version, unsent, seen: seen || Boolean(error), isCurrent });
  const draft = drafts[NEW];
  const draftRange = useMemo(() => (draft?.selection ? find(draft.selection, content) : null), [draft?.selection, content]);
  const [discarding, setDiscarding] = useState<string | null>(null);

  const path = approval?.filePath ?? data?.filePath;
  // An agent can also ask for a review of source code. Reading that as markdown would garble it.
  const views: View[] = [...(isMarkdown(path) || !path ? (['document', 'markdown', 'side'] as const) : (['markdown'] as const)), ...(snapshots.length ? (['changes'] as const) : [])];
  const [chosen, setView] = useState<View>('document');
  const view = views.includes(chosen) ? chosen : views[0]!;
  const [activeId, setActiveId] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [queueOn, setQueueOn] = useStoredState('swm:review:queue', true);
  const docRef = useRef<HTMLElement>(null);
  const phone = useMedia('(max-width: 767px)');
  const hasInspector = useMedia('(min-width: 1100px)');
  // Two columns of text need the room more than the queue does
  const hasQueue = useMedia(view === 'document' || view === 'markdown' ? '(min-width: 1400px)' : '(min-width: 1760px)');

  const title = approval?.title ?? path?.split(/[\\/]/).pop() ?? t('review.document');
  useItemTitle(ready ? title : null);
  useDocumentTitle(title);

  const marks = useMemo(() => toMarks(notes, draftRange), [notes, draftRange]);
  const spec = approval && approvalDoc(approval)?.spec;
  const resolveAsset = useCallback((file: string) => assetUrl(spec ?? '', file), [assetUrl, spec]);
  const draftText = draft?.text ?? '';
  const startComment = useCallback(
    (range: SourceRange | null) => setDraft(NEW, { text: draftText, ...(range && { selection: select(content, range) }) }),
    [setDraft, draftText, content],
  );
  /** Text that was typed only goes away when the person says so. */
  const cancel = (key: string) => {
    const before = notes.find((note) => note.comment.id === key)?.comment.comment ?? '';
    const text = drafts[key]?.text.trim() ?? '';
    if (text && text !== before) setDiscarding(key);
    else setDraft(key, null);
  };
  const compose = (key: string, { text, selection }: Draft) => (
    <Composer
      quote={key === NEW ? selection?.selectedText : undefined}
      text={text}
      isNew={key === NEW}
      onChange={(next) => setDraft(key, { text: next, selection })}
      onCancel={() => cancel(key)}
      onSave={() => setActiveId(save(key))}
    />
  );

  const showInText = (noteId: string) => {
    setActiveId(noteId);
    docRef.current?.querySelector(`[data-c="${CSS.escape(noteId)}"]`)?.scrollIntoView({ block: 'center' });
  };
  const showInList = useCallback(
    (noteId: string) => {
      setActiveId(noteId);
      if (!hasInspector) setSheetOpen(true);
      requestAnimationFrame(() => {
        const card = document.getElementById(`note-${noteId}`);
        card?.scrollIntoView({ block: 'nearest' });
        card?.focus({ preventScroll: true });
      });
    },
    [hasInspector],
  );
  const step = (by: number) => {
    const next = notes[(notes.findIndex((n) => n.comment.id === activeId) + by + notes.length) % notes.length];
    if (next) showInText(next.comment.id);
  };
  const openReview = (by: number) => {
    const waiting = waitingReviews(approvals);
    const next = waiting[waiting.findIndex((a) => a.id === id) + by];
    if (next) navigate(`/reviews/${encodeURIComponent(next.id)}`);
  };
  useShortcuts({
    n: () => step(1),
    p: () => step(activeId ? -1 : 0),
    '[': () => openReview(-1),
    ']': () => openReview(1),
    ...Object.fromEntries(views.map((v, i) => [String(i + 1), () => setView(v)])),
  });
  useEffect(() => {
    if (phone) document.documentElement.style.setProperty('--bar', '3.5rem');
    return () => void document.documentElement.style.removeProperty('--bar');
  }, [phone]);

  if (error) {
    return (
      <Page>
        {approval ? (
          <>
            <PageHeader
              title={title}
              // The request can be turned down, whatever happened to its document
              actions={mayDecide && <DecisionActions rejectOnly review={review} ready commentCount={unsent.length} sending={decision.sending} decide={decision.decide} />}
            />
            <ErrorState title={t(error === 'failed' ? 'ui.loadFailed' : `review.${error}`)} detail={path} onRetry={reload} />
          </>
        ) : (
          <ErrorState title={t('review.notFound')} detail={t('review.notFoundHint')} onRetry={reload} />
        )}
        <ButtonLink to="/reviews" className="mt-4">
          {t('review.backToList')}
        </ButtonLink>
      </Page>
    );
  }

  const composer = draft && compose(NEW, draft);
  const cards = notes.map((note) => ({
    id: note.comment.id,
    start: note.range?.start ?? -1,
    node: (
      <NoteCard
        note={note}
        active={note.comment.id === activeId}
        onActivate={() => showInText(note.comment.id)}
        editor={drafts[note.comment.id] && compose(note.comment.id, drafts[note.comment.id]!)}
        onEdit={() => setDraft(note.comment.id, { text: note.comment.comment })}
        onRemove={() => remove(note.comment.id)}
      />
    ),
  }));
  const inline = composer && hasInspector ? [...cards, { id: 'draft', start: draftRange?.start ?? -1, node: <div className="rounded-control border border-edge p-2.5">{composer}</div> }] : cards;
  const commentList = (
    <div className="space-y-2">
      {inline.toSorted((a, b) => a.start - b.start).map((card) => <div key={card.id}>{card.node}</div>)}
      {inline.length === 0 && <p className="text-ink-3">{t(approval && mayDecide ? 'review.emptyRail' : 'review.noComments')}</p>}
      {approval && mayDecide && !draft && (
        <Button size="sm" icon={<PlusIcon className="size-3.5" />} onClick={() => startComment(null)}>
          {t('review.addGeneral')}
        </Button>
      )}
    </div>
  );
  const latest = snapshots.at(-1);
  const inspector = (
    <Inspector
      approval={approval}
      filePath={data?.filePath}
      snapshots={snapshots}
      version={!latest ? 1 : latest.content === content ? latest.version : latest.version + 1}
      change={versions.base && change && { version: versions.base.version, ...change }}
      onCompare={(version) => {
        versions.setFrom(version);
        setView('changes');
        setSheetOpen(false);
      }}
      commentCount={unsent.length}
      comments={commentList}
    />
  );
  const actions = approval && mayDecide && (
    <DecisionActions
      review={review}
      ready={seen}
      commentCount={unsent.length}
      sending={decision.sending}
      decide={decision.decide}
      className={phone ? 'shrink-0 border-t border-line bg-canvas p-2' : undefined}
    />
  );

  return (
    <div className="flex h-full">
      {hasQueue && queueOn && (
        <div className="w-60 shrink-0 border-e border-line">
          <ReviewQueue activeId={id} />
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex min-h-11 shrink-0 items-center gap-3 border-b border-line px-4 py-1.5 max-md:flex-wrap">
          {hasQueue && (
            <IconButton label={t('review.toggleQueue')} aria-pressed={queueOn} onClick={() => setQueueOn(!queueOn)} className="-ms-2 aria-pressed:bg-transparent aria-pressed:hover:bg-hover">
              <ViewColumnsIcon />
            </IconButton>
          )}
          <h1 title={title} className="min-w-0 truncate text-base font-semibold max-md:w-full max-md:whitespace-normal">
            {title}
          </h1>
          {approval && <StatusBadge status="in-review" />}
          <span className="flex-1" />
          {!phone && actions}
        </header>
        <div className="flex min-h-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col bg-paper">
            <div className="flex shrink-0 items-center gap-2 overflow-x-auto border-b border-line px-4 py-1.5">
              <SegmentedControl
                label={t('review.view')}
                value={view}
                onChange={setView}
                items={views.map((v) => ({ id: v, label: t(views.length > 2 || v !== 'markdown' ? `review.views.${v}` : 'review.views.source') }))}
                className={views.includes('side') ? '[&>label:nth-of-type(3)]:max-md:hidden' : undefined}
              />
              <span className="flex-1" />
              {!hasInspector && (
                <Button size="sm" icon={<ChatBubbleLeftRightIcon className="size-3.5" />} onClick={() => setSheetOpen(true)}>
                  <span className="max-sm:sr-only">{t('review.detailsAndComments')}</span>
                  {unsent.length > 0 && <span className="tabular">({unsent.length})</span>}
                </Button>
              )}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {approval && changed && (
                <div role="status" className="flex flex-wrap items-center gap-3 border-b border-line bg-hover px-5 py-2">
                  <span className="flex-1">{t('review.changed')}</span>
                  <Button size="sm" onClick={acceptChange}>
                    {t('ui.dismiss')}
                  </Button>
                </div>
              )}
              {ready && approval && !mayDecide && <p className="border-b border-line px-5 py-2.5 text-ink-2">{t('review.readOnly', { role: t('people.roles.reviewer.name') })}</p>}
              {ready && !approval && <p className="border-b border-line px-5 py-2.5 text-ink-2">{t('review.closed')}</p>}
              {!ready && <div className="p-6"><SkeletonRows rows={6} /></div>}
              {ready &&
                (view === 'changes' ? (
                  <ChangesView snapshots={snapshots} versions={versions} />
                ) : (
                  <ReviewDocument
                    docRef={docRef}
                    source={content}
                    marks={marks}
                    view={view}
                    activeId={activeId}
                    assetUrl={spec ? resolveAsset : undefined}
                    onComment={approval && mayDecide ? startComment : undefined}
                    onActivate={showInList}
                  />
                ))}
            </div>
          </div>
          {hasInspector && (
            <aside aria-label={t('review.detailsAndComments')} className="w-76 shrink-0 overflow-y-auto border-s border-line">
              {inspector}
            </aside>
          )}
        </div>
        {phone && actions}
      </div>

      <Drawer open={sheetOpen && !hasInspector} onClose={() => setSheetOpen(false)} title={t('review.detailsAndComments')} width="24rem" bodyClassName="px-0">
        {inspector}
      </Drawer>
      <Dialog open={Boolean(draft) && !hasInspector} onClose={() => cancel(NEW)} title={draft?.selection ? t('review.comment') : t('review.addGeneral')}>
        {composer}
      </Dialog>
      <DiscardDialog
        open={discarding !== null}
        onStay={() => setDiscarding(null)}
        onDiscard={() => {
          if (discarding) setDraft(discarding, null);
          setDiscarding(null);
        }}
      />
    </div>
  );
}
