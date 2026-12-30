import { useDeferredValue, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { BoldIcon, ChartBarSquareIcon, CodeBracketIcon, LinkIcon, ListBulletIcon, TableCellsIcon } from '@heroicons/react/24/outline';
import type { Result } from '../api/types';
import { cn } from '../lib/cn';
import { useMedia } from '../lib/useMedia';
import { Markdown } from '../markdown/Markdown';
import { useNotifications } from '../notifications/NotificationProvider';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { SegmentedControl } from '../ui/Tabs';
import { ConflictDialog } from './ConflictDialog';
import { applyFormat, restoreLineEndings, withPlainLineEndings, type Format } from './format';
import { useUnsavedGuard } from './useUnsavedGuard';

export interface DocumentVersion {
  content: string;
  lastModified: string;
}

interface Props {
  label: string;
  /** The newest version on disk. It can change while someone types. */
  latest: DocumentVersion;
  /** Refuses with 409 when the file is no longer the version the text started from. */
  save: (content: string, lastModified: string) => Promise<Result<{ lastModified?: string }>>;
  onSaved: (version: DocumentVersion) => void;
  /** Reads the file again after a refused save. */
  reload: () => Promise<DocumentVersion | null>;
  onClose: () => void;
  assetUrl?: (path: string) => string;
}

const FORMATS: { id: Format; icon: ReactNode; shortcut?: string }[] = [
  { id: 'bold', icon: <BoldIcon />, shortcut: 'Ctrl B' },
  { id: 'list', icon: <ListBulletIcon /> },
  { id: 'link', icon: <LinkIcon /> },
  { id: 'code', icon: <CodeBracketIcon /> },
  { id: 'table', icon: <TableCellsIcon /> },
  { id: 'mermaid', icon: <ChartBarSquareIcon /> },
];

/** Plain markdown with a live preview. Every character that is not edited stays exactly as it was. */
export function MarkdownEditor({ label, latest, save, onSaved, reload, onClose, assetUrl }: Props) {
  const { t } = useTranslation();
  const { toast } = useNotifications();
  const [base, setBase] = useState(latest);
  const [text, setText] = useState(() => withPlainLineEndings(latest.content));
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState<DocumentVersion | null>(null);
  const [pane, setPane] = useState<'write' | 'preview'>('write');
  const both = useMedia('(min-width: 900px)');
  const field = useRef<HTMLTextAreaElement>(null);
  const preview = useRef<HTMLDivElement>(null);
  const shown = useDeferredValue(text);

  const dirty = text !== withPlainLineEndings(base.content);
  const { dialog, ask } = useUnsavedGuard(dirty);

  // The file changed on disk. Follow it while there is nothing to lose, otherwise say so and keep the text.
  const changedOnDisk = latest.lastModified !== base.lastModified && latest.content !== base.content;
  useEffect(() => {
    if (latest.lastModified === base.lastModified) return;
    if (!dirty) setText(withPlainLineEndings(latest.content));
    if (!dirty || latest.content === base.content) setBase(latest);
  }, [latest, base, dirty]);

  useEffect(() => field.current?.focus({ preventScroll: true }), []);

  const store = async (from: DocumentVersion) => {
    if (saving) return;
    setSaving(true);
    const content = restoreLineEndings(from.content, text);
    const result = await save(content, from.lastModified);
    setSaving(false);
    if (result.status === 409) {
      const current = await reload();
      if (current) setConflict(current);
      else toast({ tone: 'error', message: t('editor.saveFailed'), detail: result.error });
      return;
    }
    if (!result.ok) return toast({ tone: 'error', message: t('editor.saveFailed'), detail: result.error });
    const version = { content, lastModified: result.data?.lastModified ?? from.lastModified };
    setConflict(null);
    setBase(version);
    onSaved(version);
    toast({ tone: 'success', message: t('editor.saved', { name: label }) });
  };

  const format = (kind: Format) => {
    const el = field.current;
    if (!el) return;
    const edit = applyFormat(kind, el.value, el.selectionStart, el.selectionEnd);
    el.focus();
    el.setSelectionRange(edit.from, edit.to);
    // The old command is the only way that keeps the undo history of the browser
    if (!document.execCommand('insertText', false, edit.text)) {
      el.setRangeText(edit.text, edit.from, edit.to);
      setText(el.value);
    }
    el.setSelectionRange(...edit.select);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key === 's') {
      if (dirty) void store(base);
    } else if (key === 'b') format('bold');
    else return;
    e.preventDefault();
  };
  const follow = () => {
    const from = field.current;
    const to = preview.current;
    if (!from || !to) return;
    const range = from.scrollHeight - from.clientHeight;
    to.scrollTop = range > 0 ? (from.scrollTop / range) * (to.scrollHeight - to.clientHeight) : 0;
  };

  const state = saving ? t('editor.saving') : dirty ? t('editor.unsaved') : t('editor.upToDate');
  return (
    <section aria-label={t('editor.label', { name: label })} onKeyDown={onKeyDown} className="flex h-full min-h-96 flex-col overflow-clip rounded-panel border border-line bg-paper">
      <div className="flex flex-wrap items-center gap-x-1 gap-y-2 border-b border-line px-2 py-1.5">
        <div role="toolbar" aria-label={t('editor.formatting')} className="flex">
          {FORMATS.map(({ id, icon, shortcut }) => (
            <IconButton key={id} label={t(`editor.format.${id}`)} shortcut={shortcut} disabled={!both && pane === 'preview'} onClick={() => format(id)}>
              {icon}
            </IconButton>
          ))}
        </div>
        {!both && (
          <SegmentedControl
            label={t('review.view')}
            value={pane}
            onChange={setPane}
            items={[
              { id: 'write', label: t('editor.write') },
              { id: 'preview', label: t('editor.preview') },
            ]}
          />
        )}
        <span className="flex-1" />
        <span role="status" className="px-2 text-xs text-ink-3 max-sm:sr-only">
          {state}
        </span>
        <Button variant="ghost" onClick={async () => (!dirty || (await ask())) && onClose()}>
          {t(dirty ? 'ui.cancel' : 'ui.close')}
        </Button>
        <Button variant="primary" loading={saving} disabled={!dirty} onClick={() => void store(base)} title="Ctrl + S">
          {t('ui.save')}
        </Button>
      </div>
      {changedOnDisk && dirty && (
        <div role="alert" className="flex flex-wrap items-center gap-3 border-b border-line bg-hover px-4 py-2">
          <span className="flex-1">{t('editor.changedOnDisk')}</span>
          <Button size="sm" onClick={() => setConflict(latest)}>
            {t('review.compare')}
          </Button>
        </div>
      )}
      <div className={cn('grid min-h-0 flex-1', both && 'grid-cols-2')}>
        <textarea
          ref={field}
          aria-label={t('editor.source', { name: label })}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onScroll={follow}
          spellCheck={false}
          dir="auto"
          hidden={!both && pane === 'preview'}
          className="min-h-0 resize-none bg-transparent px-5 py-5 font-mono text-sm leading-[1.7] [font-variant-ligatures:none] focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-edge"
        />
        <div
          ref={preview}
          role="region"
          aria-label={t('editor.preview')}
          tabIndex={0}
          hidden={!both && pane === 'write'}
          className={cn('min-h-0 overflow-y-auto px-6 py-5 focus-visible:-outline-offset-2', both && 'border-s border-line')}
        >
          <div dir="auto" className="doc mx-auto">
            <Markdown source={shown} assetUrl={assetUrl} />
          </div>
        </div>
      </div>
      <ConflictDialog
        disk={conflict}
        mine={text}
        saving={saving}
        onClose={() => setConflict(null)}
        onOverwrite={() => conflict && void store(conflict)}
        onUseDisk={() => {
          if (!conflict) return;
          setBase(conflict);
          setText(withPlainLineEndings(conflict.content));
          onSaved(conflict);
          setConflict(null);
        }}
      />
      {dialog}
    </section>
  );
}
