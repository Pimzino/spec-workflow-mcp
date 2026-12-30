import { useEffect, useId, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { XMarkIcon } from '@heroicons/react/24/outline';
import { cn } from '../lib/cn';
import { IconButton } from './IconButton';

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
}

/** Native <dialog>: focus trap, inert background and Escape come from the browser. */
function Modal({ open, onClose, title, children, className, width, side, hideTitle, description, footer, bodyClassName }: ModalProps) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // The browser would pick the close button. A field is what people came for, otherwise the dialog itself.
      (dialog.querySelector<HTMLElement>('textarea, input') ?? dialog).focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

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
      onPointerDown={(e) => e.target === ref.current && onClose()}
      style={width ? ({ '--w': width } as React.CSSProperties) : undefined}
      className={cn('modal focus-visible:outline-none', className)}
    >
      {open && (
        <>
          <header className={cn('flex shrink-0 items-start justify-between gap-4 px-5 pt-4 pb-1', hideTitle && 'sr-only')}>
            <h2 id={`${id}t`} className="pt-1 text-lg font-medium">
              {title}
            </h2>
            {!hideTitle && (
              <IconButton label={t('ui.close')} onClick={onClose} className="-me-2">
                <XMarkIcon />
              </IconButton>
            )}
          </header>
          <div className={cn('min-h-0 flex-1 overflow-y-auto px-5 pb-5', bodyClassName)}>
            {description && (
              <p id={`${id}d`} className="mb-4 text-ink-2">
                {description}
              </p>
            )}
            {children}
          </div>
          {footer && (
            <footer className="flex shrink-0 flex-wrap justify-end gap-2 px-5 pb-5">{footer}</footer>
          )}
        </>
      )}
    </dialog>
  );
}

type DialogProps = Omit<ModalProps, 'className' | 'side'>;

export function Dialog(props: DialogProps) {
  return <Modal {...props} className="modal-dialog" />;
}

export function Drawer({ side = 'end', ...props }: DialogProps & { side?: 'start' | 'end' }) {
  return <Modal {...props} side={side} className="modal-drawer" />;
}
