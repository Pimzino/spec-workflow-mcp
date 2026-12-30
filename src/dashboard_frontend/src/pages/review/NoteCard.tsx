import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { PencilIcon, TrashIcon } from '@heroicons/react/24/outline';
import { cn } from '../../lib/cn';
import { plainQuote } from '../../markdown/selection';
import { Button } from '../../ui/Button';
import { Textarea } from '../../ui/Field';
import { IconButton } from '../../ui/IconButton';
import type { Note } from './comments';

interface ComposerProps {
  quote?: string;
  initial?: string;
  onSave: (text: string) => void;
  onCancel: () => void;
}

export function Composer({ quote, initial = '', onSave, onCancel }: ComposerProps) {
  const { t } = useTranslation();
  const [text, setText] = useState(initial);
  const root = useRef<HTMLDivElement>(null);
  // Wait a frame: the rail places the card after it is mounted.
  useEffect(() => {
    const frame = requestAnimationFrame(() => root.current?.scrollIntoView({ block: 'nearest' }));
    return () => cancelAnimationFrame(frame);
  }, []);
  const save = () => text.trim() && onSave(text.trim());
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save();
    else if (e.key === 'Escape') onCancel();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    <div ref={root} className="scroll-my-4 space-y-2">
      {quote && <p className="line-clamp-2 text-sm text-ink-3">{plainQuote(quote)}</p>}
      <Textarea
        autoFocus
        rows={3}
        aria-label={t('review.commentLabel')}
        placeholder={t('review.commentPlaceholder')}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
      />
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onCancel}>
          {t('ui.cancel')}
        </Button>
        <Button size="sm" variant="primary" disabled={!text.trim()} onClick={save} title="Ctrl + Enter">
          {initial ? t('ui.save') : t('review.addComment')}
        </Button>
      </div>
    </div>
  );
}

interface CardProps {
  note: Note;
  active: boolean;
  onActivate: () => void;
  onEdit: (text: string) => void;
  onRemove: () => void;
}

export function NoteCard({ note, active, onActivate, onEdit, onRemove }: CardProps) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  const { comment, n } = note;
  const label = n ? t('review.commentN', { n }) : comment.type === 'general' ? t('review.addGeneral') : t('review.textChanged');

  return (
    <article
      id={`note-${comment.id}`}
      aria-label={label}
      tabIndex={-1}
      onClick={(e) => (e.target as Element).closest('button, textarea') || onActivate()}
      className={cn(
        'group/note cursor-pointer rounded-control border border-line bg-paper p-2.5 transition-colors duration-150 hover:border-edge focus-visible:outline-none',
        active && 'border-ink hover:border-ink',
      )}
    >
      {editing ? (
        <Composer
          initial={comment.comment}
          onCancel={() => setEditing(false)}
          onSave={(text) => {
            onEdit(text);
            setEditing(false);
          }}
        />
      ) : (
        <>
          <div className="mb-0.5 flex min-h-6 items-center gap-2">
            {n ? (
              <span className="grid h-4 min-w-4 place-items-center rounded-[3px] bg-mark px-1 text-[0.6875rem] font-medium text-on-mark">{n}</span>
            ) : (
              <span className="text-sm text-ink-3">{label}</span>
            )}
            {comment.selectedText && <span className="min-w-0 flex-1 truncate text-sm text-ink-3">{plainQuote(comment.selectedText)}</span>}
            <span
              className={cn(
                'ms-auto flex shrink-0 opacity-0 transition-opacity duration-150 group-focus-within/note:opacity-100 group-hover/note:opacity-100 pointer-coarse:opacity-100',
                active && 'opacity-100',
              )}
            >
              <IconButton size="sm" label={t('review.editComment')} onClick={() => setEditing(true)}>
                <PencilIcon />
              </IconButton>
              <IconButton size="sm" label={t('review.deleteComment')} onClick={onRemove}>
                <TrashIcon />
              </IconButton>
            </span>
          </div>
          <p className="break-words whitespace-pre-wrap"><bdi>{comment.comment}</bdi></p>
        </>
      )}
    </article>
  );
}
