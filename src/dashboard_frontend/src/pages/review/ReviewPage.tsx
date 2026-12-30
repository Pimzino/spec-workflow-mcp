import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { QuestionMarkCircleIcon } from '@heroicons/react/24/outline';
import { useApi } from '../../api/ApiProvider';
import { approvalDoc, waitingReviews } from '../../api/phases';
import { Page } from '../../app/Page';
import { useShortcutHelp } from '../../app/Shortcuts';
import { cn } from '../../lib/cn';
import { useMedia } from '../../lib/useMedia';
import { useShortcuts } from '../../lib/useShortcuts';
import type { SourceRange } from '../../markdown/sourceMap';
import { Button, ButtonLink } from '../../ui/Button';
import { Dialog, Drawer } from '../../ui/Dialog';
import { IconButton } from '../../ui/IconButton';
import { ErrorState, SkeletonRows } from '../../ui/states';
import { SegmentedControl } from '../../ui/Tabs';
import { ChangesView } from './ChangesView';
import { CommentRail } from './CommentRail';
import { toMarks, useComments } from './comments';
import { DecisionBar } from './DecisionBar';
import { Composer, NoteCard } from './NoteCard';
import { ReviewDocument } from './ReviewDocument';
import { ReviewHeader } from './ReviewHeader';
import { useDecision } from './useDecision';
import { useReview } from './useReview';
import { useChangeCount, useVersions } from './versions';

type View = 'document' | 'markdown' | 'side' | 'changes';

export default function ReviewPage({ id }: { id: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const showHelp = useShortcutHelp();
  const { approvals, assetUrl } = useApi();
  const { approval, data, error, ready, reload } = useReview(id);
  const content = data?.content ?? '';
  const snapshots = data?.snapshots ?? [];
  const versions = useVersions(snapshots, content);
  const change = useChangeCount(versions.base, content);
  const { comments, notes, add, edit, remove } = useComments(id, content);
  const decision = useDecision(approval, comments);

  const [view, setView] = useState<View>('document');
  const [draft, setDraft] = useState<{ range: SourceRange | null } | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const docRef = useRef<HTMLElement>(null);
  const wide = useMedia('(min-width: 1240px)');
  const rail = wide && view !== 'side' && view !== 'changes';

  const marks = useMemo(() => toMarks(notes, draft?.range ?? null), [notes, draft]);
  const spec = approval && approvalDoc(approval)?.spec;
  const resolveAsset = useCallback((path: string) => assetUrl(spec ?? '', path), [assetUrl, spec]);
  const startComment = useCallback((range: SourceRange | null) => setDraft({ range }), []);

  const activate = useCallback(
    (noteId: string) => {
      setActiveId(noteId);
      if (!rail) setListOpen(true);
      requestAnimationFrame(() => document.getElementById(`note-${noteId}`)?.focus({ preventScroll: true }));
    },
    [rail],
  );
  const step = (by: number) => {
    const next = notes[(notes.findIndex((n) => n.comment.id === activeId) + by + notes.length) % notes.length];
    if (!next) return;
    setActiveId(next.comment.id);
    docRef.current?.querySelector(`[data-c="${CSS.escape(next.comment.id)}"]`)?.scrollIntoView({ block: 'center' });
  };
  const openReview = (by: number) => {
    const waiting = waitingReviews(approvals);
    const next = waiting[waiting.findIndex((a) => a.id === id) + by];
    if (next) navigate(`/reviews/${encodeURIComponent(next.id)}`);
  };
  const views: View[] = snapshots.length ? ['document', 'markdown', 'side', 'changes'] : ['document', 'markdown', 'side'];
  useShortcuts({
    n: () => step(1),
    p: () => step(activeId ? -1 : 0),
    '[': () => openReview(-1),
    ']': () => openReview(1),
    ...Object.fromEntries(views.map((v, i) => [String(i + 1), () => setView(v)])),
  });

  // Toasts stay clear of the decision bar.
  useEffect(() => {
    document.documentElement.style.setProperty('--bar', wide ? '5rem' : '8rem');
    return () => void document.documentElement.style.removeProperty('--bar');
  }, [wide]);

  if (error) {
    return (
      <Page>
        <ErrorState title={t('review.notFound')} detail={t('review.notFoundHint')} onRetry={reload} />
        <ButtonLink to="/reviews" className="mt-4">
          {t('review.backToList')}
        </ButtonLink>
      </Page>
    );
  }
  if (!ready) {
    return (
      <Page wide>
        <SkeletonRows rows={5} />
      </Page>
    );
  }

  const composer = draft && (
    <Composer
      quote={draft.range ? content.slice(draft.range.start, draft.range.end) : undefined}
      onCancel={() => setDraft(null)}
      onSave={(text) => {
        setActiveId(add(text, draft.range));
        setDraft(null);
      }}
    />
  );
  const cards = notes.map((note) => ({
    id: note.comment.id,
    placed: Boolean(note.range),
    start: note.range?.start ?? -1,
    node: (
      <NoteCard
        note={note}
        active={note.comment.id === activeId}
        onActivate={() => setActiveId(note.comment.id)}
        onEdit={(text) => edit(note.comment.id, text)}
        onRemove={() => remove(note.comment.id)}
      />
    ),
  }));
  const draftCard = composer && {
    id: 'draft',
    placed: Boolean(draft?.range),
    start: draft?.range?.start ?? -1,
    node: <div className="rounded-panel bg-paper p-3 shadow-float">{composer}</div>,
  };
  const railItems = (draftCard ? [...cards, draftCard] : cards).toSorted((a, b) => a.start - b.start);

  return (
    <Page wide className="flex min-h-dvh flex-col pt-1 pb-0 lg:pb-0">
      <ReviewHeader
        approval={approval}
        filePath={data?.filePath}
        change={versions.base && change && { version: versions.base.version, ...change }}
        onShowChanges={() => setView('changes')}
      />
      {!approval && <p className="mb-4 rounded-panel bg-paper px-4 py-3 text-ink-2">{t('review.closed')}</p>}

      <div className="sticky top-0 z-10 -mx-2 flex items-center gap-2 overflow-x-auto bg-canvas px-2 py-2.5">
        <SegmentedControl
          label={t('review.view')}
          value={view}
          onChange={setView}
          items={views.map((v) => ({ id: v, label: t(`review.views.${v}`) }))}
          className="[&>label:nth-of-type(3)]:max-md:hidden"
        />
        <span className="flex-1" />
        <IconButton label={t('shortcuts.title')} shortcut="?" onClick={showHelp} className="pointer-coarse:hidden">
          <QuestionMarkCircleIcon />
        </IconButton>
      </div>

      <div className={cn('flex-1', rail && 'grid grid-cols-[minmax(0,1fr)_17.5rem] items-start gap-6')}>
        {view === 'changes' ? (
          <ChangesView snapshots={snapshots} versions={versions} />
        ) : (
          <ReviewDocument
            docRef={docRef}
            source={content}
            marks={marks}
            view={view}
            activeId={activeId}
            assetUrl={spec ? resolveAsset : undefined}
            onComment={approval ? startComment : undefined}
            onActivate={activate}
          />
        )}
        {rail && (
          <aside aria-label={t('review.commentsTitle')}>
            <CommentRail
              docRef={docRef}
              items={railItems}
              empty={approval && <p className="px-1 pt-2 text-ink-3">{t('review.emptyRail')}</p>}
            />
          </aside>
        )}
      </div>

      {approval && (
        <DecisionBar
          className={rail ? 'me-[19rem]' : undefined}
          commentCount={comments.length}
          sending={decision.sending}
          decide={decision.decide}
          onAddGeneral={() => startComment(null)}
          onShowComments={rail ? undefined : () => setListOpen(true)}
        />
      )}

      <Drawer open={listOpen && !rail} onClose={() => setListOpen(false)} title={t('review.commentsTitle')} width="24rem">
        <div className="space-y-3 pt-2">
          {cards.map((card) => (
            <div key={card.id}>{card.node}</div>
          ))}
          {!cards.length && <p className="text-ink-3">{t('review.emptyRail')}</p>}
          <Button onClick={() => startComment(null)}>{t('review.addGeneral')}</Button>
        </div>
      </Drawer>
      <Dialog open={Boolean(draft) && !rail} onClose={() => setDraft(null)} title={draft?.range ? t('review.comment') : t('review.addGeneral')}>
        {composer}
      </Dialog>
    </Page>
  );
}
