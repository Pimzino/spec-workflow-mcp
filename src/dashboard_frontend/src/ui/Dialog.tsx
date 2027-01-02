import { useEffect, useId, useLayoutEffect, useRef, type MouseEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { XMarkIcon } from '@heroicons/react/24/outline';
import { cn } from '../lib/cn';
import { IconButton } from './IconButton';
import { MESSAGES, showMessagesIn, takeMessagesFrom } from './messages';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children?: ReactNode;
  className: string;
  width?: string;
  side?: 'start' | 'end';
  hideTitle?: boolean;
  description?: ReactNode;
  footer?: ReactNode;
  bodyClassName?: string;
  /** Sits near the top instead of the middle, so a list that changes height does not jump. */
  top?: boolean;
  /** For a dialog that decides something: the second half of a double click does not press its buttons. */
  guarded?: boolean;
}

/** The browser counts clicks that follow each other quickly in one place. */
const ignoreSecondClick = (e: MouseEvent) => {
  if (e.detail > 1) e.stopPropagation();
};

/** The backdrop and the dialog's own scroll bars both report the dialog as target. Only the backdrop is outside its box. */
const isOutside = (e: MouseEvent<HTMLDialogElement>) => {
  const box = e.currentTarget.getBoundingClientRect();
  return e.target === e.currentTarget && (e.clientX < box.left || e.clientX >= box.right || e.clientY < box.top || e.clientY >= box.bottom);
};

/** Native <dialog>: focus trap, inert background and Escape come from the browser. */
function Modal({ open, onClose, title, children, className, width, side, hideTitle, description, footer, bodyClassName, guarded }: ModalProps) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDialogElement>(null);
  const region = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // The browser would pick the close button. A field is what people came for, otherwise the dialog itself.
      (dialog.querySelector<HTMLElement>('textarea, input:not([hidden])') ?? dialog).focus();
      region.current!.parentElement!.showPopover();
    }
    // Not before: the dialog has to remember a message that has the focus
    if (open) showMessagesIn(region.current!);
  }, [open]);
  // Layout effects run first: a dialog that closes gives the focus back before another one opens and remembers where it was
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (open || !dialog?.open) return;
    // Chrome reports no selection once the field with the caret is removed, but keeps it. The field that gets the focus back would ignore the keyboard
    const selection = getSelection();
    if (selection?.rangeCount === 0) selection.removeAllRanges();
    takeMessagesFrom(region.current!);
    region.current!.parentElement!.hidePopover();
    dialog.close();
  }, [open]);
  useLayoutEffect(() => {
    const own = region.current!;
    return () => takeMessagesFrom(own);
  }, []);

  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      data-side={side}
      aria-labelledby={`${id}t`}
      aria-describedby={description ? `${id}d` : undefined}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={(e) => {
        // A key that is still held from before must not confirm
        if (e.repeat && (e.key === 'Enter' || e.key === ' ') && (e.target as Element).closest('button')) e.preventDefault();
      }}
      onMouseDown={(e) => {
        if (!isOutside(e)) return;
        // The dialog gives the focus back. The browser would then move it to the page around the dialog
        e.preventDefault();
        onClose();
      }}
      style={width ? ({ '--w': width } as React.CSSProperties) : undefined}
      className={cn('modal focus-visible:outline-none', className)}
    >
      {open && (
        <>
          <header className={cn('flex shrink-0 items-start justify-between gap-4 px-4 pt-3 pb-1', hideTitle && 'sr-only')}>
            <h2 id={`${id}t`} className="min-w-0 pt-1 text-base font-medium wrap-anywhere">
              {title}
            </h2>
            {!hideTitle && (
              <IconButton label={t('ui.close')} onClick={onClose} className="-me-2">
                <XMarkIcon />
              </IconButton>
            )}
          </header>
          <div className={cn('min-h-0 flex-1 overflow-y-auto px-4 pb-4', bodyClassName)}>
            {description && (
              <p id={`${id}d`} className="mb-4 whitespace-pre-line text-ink-2">
                {description}
              </p>
            )}
            {children}
          </div>
          {footer && (
            <footer onClickCapture={guarded ? ignoreSecondClick : undefined} className="flex shrink-0 flex-wrap justify-end gap-2 px-4 pb-4">{footer}</footer>
          )}
        </>
      )}
      {/* A popover, because fixed elements move along while the dialog slides in. On a phone on its side, the buttons of the dialog are at the bottom */}
      <div popover="manual" className={cn(MESSAGES, 'inset-auto end-4 bottom-4 m-0 [@media(max-height:30rem)]:top-4 [@media(max-height:30rem)]:bottom-auto overflow-visible border-0 bg-transparent p-0 text-ink')}>
        <div ref={region} aria-live="polite" />
      </div>
    </dialog>
  );
}

type DialogProps = Omit<ModalProps, 'className' | 'side'>;

export function Dialog({ top, ...props }: DialogProps) {
  return <Modal {...props} className={cn('modal-dialog', top && 'mt-[12dvh]')} />;
}

export function Drawer({ side = 'end', ...props }: DialogProps & { side?: 'start' | 'end' }) {
  return <Modal {...props} side={side} className="modal-drawer" />;
}
