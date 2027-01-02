import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { PencilSquareIcon } from '@heroicons/react/24/outline';
import { useMay } from '../api/AuthProvider';
import type { DocumentState, DocumentVersion, Result, StoredDocument } from '../api/types';
import { useStoredState } from '../lib/useStoredState';
import { Markdown } from '../markdown/Markdown';
import { SourceView } from '../markdown/SourceView';
import { Button } from '../ui/Button';
import { CopyButton } from '../ui/CopyButton';
import { frame } from '../ui/Panel';
import { ErrorState, SkeletonRows } from '../ui/states';
import { SegmentedControl } from '../ui/Tabs';
import { Time } from '../ui/Time';
import { MarkdownEditor } from './MarkdownEditor';

const NO_MARKS: never[] = [];

interface Props {
  label: string;
  /** Path inside the project. */
  path: string;
  /** Undefined while it loads. */
  document: StoredDocument | undefined;
  onRetry: () => Promise<unknown>;
  empty: (create: (() => void) | undefined) => ReactNode;
  assetUrl?: (path: string) => string;
  /** Leave out for a document that cannot be changed. */
  editing?: {
    save: (content: string, version: string) => Promise<Result<DocumentState>>;
    onSaved: (version: DocumentVersion) => void;
    reload: () => Promise<DocumentVersion | null>;
  };
  note?: ReactNode;
}

export const readable = (document: StoredDocument | undefined) => (document === 'unreadable' ? null : (document ?? null));

/** Reads a document and, where that is allowed, edits it in the same place. */
export function DocumentView({ label, path, document: current, onRetry, empty, assetUrl, editing, note }: Props) {
  const { t } = useTranslation();
  const [view, setView] = useStoredState<'document' | 'markdown'>('swm:document:view', 'document');
  const [open, setOpen] = useState(false);
  // An editor that is open stays, so that nobody loses text when the role changes
  const mayEdit = useMay('reviewer');
  const edit = editing && mayEdit ? () => setOpen(true) : undefined;

  // While a document cannot be read, an open editor stays with what somebody is writing
  const [document, setDocument] = useState(current === 'unreadable' ? undefined : current);
  if (current !== 'unreadable' && current !== document) setDocument(current);
  const problem = current === 'unreadable' && <ErrorState title={t('ui.loadFailed')} detail={t('review.unreadable')} onRetry={() => void onRetry()} />;
  if (editing && open && document !== undefined) {
    return (
      <>
        {problem}
        <div className="h-[calc(100dvh-13rem)] min-h-96">
          {/* A file that does not exist yet has an empty version. Any other that appears is then a conflict. */}
          <MarkdownEditor label={label} latest={document ?? { content: '', lastModified: '', version: '' }} assetUrl={assetUrl} onClose={() => setOpen(false)} {...editing} />
        </div>
      </>
    );
  }
  if (problem) return problem;
  if (document === undefined) return <SkeletonRows rows={6} />;
  if (document === null) return empty(edit);
  return (
    <article aria-label={label} className={frame}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-3 py-1.5">
        <SegmentedControl
          label={t('review.view')}
          value={view}
          onChange={setView}
          items={[
            { id: 'document', label: t('review.views.document') },
            { id: 'markdown', label: t('review.views.markdown') },
          ]}
        />
        <span className="flex min-w-0 items-center gap-1 text-ink-3 max-md:hidden">
          <bdi dir="ltr" title={path} className="truncate font-mono text-xs">
            {path}
          </bdi>
          <CopyButton text={path} />
        </span>
        <span className="flex-1" />
        {note}
        <span className="text-xs text-ink-3">
          {t('specs.columns.changed')}: <Time at={document.lastModified} />
        </span>
        {edit && (
          <Button icon={<PencilSquareIcon className="size-4" />} onClick={edit}>
            {t('editor.edit')}
          </Button>
        )}
      </div>
      <div className="px-5 py-7 sm:px-10">
        {view === 'document' ? (
          <div dir="auto" className="doc mx-auto">
            <Markdown source={document.content} assetUrl={assetUrl} />
          </div>
        ) : (
          <div className="mx-auto max-w-4xl">
            <SourceView source={document.content} marks={NO_MARKS} />
          </div>
        )}
      </div>
    </article>
  );
}
