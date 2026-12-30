import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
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
  text: string;
  isNew?: boolean;
  onChange: (text: string) => void;
  onSave: () => void;
  onCancel: () => void;
}

/** The text belongs to the page, which keeps it when this field goes away. */
export function Composer({ quote, text, isNew, onChange, onSave, onCancel }: ComposerProps) {
  const { t } = useTranslation();
  const root = useRef<HTMLDivElement>(null);
  // Wait a frame: the rail places the card after it is mounted.
  useEffect(() => {
    const frame = requestAnimationFrame(() => root.current?.scrollIntoView({ block: 'nearest' }));
    return () => cancelAnimationFrame(frame);
  }, []);
  const save = () => text.trim() && onSave();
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
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
      />
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onCancel}>
          {t('ui.cancel')}
        </Button>
        <Button size="sm" variant="primary" disabled={!text.trim()} onClick={save} title="Ctrl + Enter">
          {isNew ? t('review.addComment') : t('ui.save')}
        </Button>
      </div>
    </div>
  );
}

interface CardProps {
  note: Note;
  active: boolean;
  onActivate: () => void;
  /** The text field, while the comment is edited. */
  editor?: ReactNode;
  onEdit: () => void;
  onRemove: () => void;
}

export function NoteCard({ note, active, editor, onActivate, onEdit, onRemove }: CardProps) {
  const { t } = useTranslation();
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
      {editor ?? (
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
              <IconButton size="sm" label={t('review.editComment')} onClick={onEdit}>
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
