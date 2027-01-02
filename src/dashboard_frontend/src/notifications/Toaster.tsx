import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CheckCircleIcon, ExclamationCircleIcon, EyeIcon, InformationCircleIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { cn } from '../lib/cn';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { MESSAGES, messages, showMessagesIn, takeMessagesFrom } from '../ui/messages';
import { SupportReminder } from '../app/SupportReminder';

export interface ToastData {
  id: number;
  /** Set to show a message only once at a time. */
  key?: string;
  message: string;
  detail?: string;
  tone: 'info' | 'success' | 'error' | 'attention';
  href?: string;
  linkText?: string;
  action?: { label: string; run: () => void };
}

const LOOK = {
  info: { icon: InformationCircleIcon, className: 'text-ink-2' },
  success: { icon: CheckCircleIcon, className: 'text-ok' },
  error: { icon: ExclamationCircleIcon, className: 'text-bad' },
  attention: { icon: EyeIcon, className: 'rounded-full bg-mark p-0.5 text-on-mark' },
};

export function Toaster({ toasts, onDismiss }: { toasts: ToastData[]; onDismiss: (id: number) => void }) {
  const { t } = useTranslation();
  const region = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const own = region.current!;
    showMessagesIn(own);
    return () => takeMessagesFrom(own);
  }, []);
  /** What had the focus before a message took it. */
  const before = useRef<HTMLElement>(null);
  const dismiss = (id: number) => {
    // The button that has the focus goes away with its message
    if (document.activeElement!.closest(`[data-toast="${id}"]`)) before.current?.focus({ preventScroll: true });
    onDismiss(id);
  };
  return (
    <div
      className={cn(MESSAGES, 'bottom-[calc(1rem+var(--bar,0px))]')}
      onFocus={({ relatedTarget }) => {
        if (relatedTarget && !messages.contains(relatedTarget)) before.current = relatedTarget as HTMLElement;
      }}
    >
      {/* The card is not a message: outside the live region, a screen reader only reads it on request */}
      <div ref={region} aria-live="polite" />
      {createPortal(
        // A click on a button leaves the focus where it is. Safari would move it to what is around the message
        <section aria-label={t('notify.region')} onMouseDown={(e) => (e.target as Element).closest('button') && e.preventDefault()} className="flex flex-col gap-2 not-empty:mb-2">
          {toasts.map((toast) => (
            <Toast key={toast.id} toast={toast} onDismiss={() => dismiss(toast.id)} />
          ))}
        </section>,
        messages,
      )}
      <SupportReminder />
    </div>
  );
}

export function Toast({ toast, onDismiss }: { toast: ToastData; onDismiss: () => void }) {
  const { t } = useTranslation();
  const [held, setHeld] = useState(false);
  const { icon: Icon, className } = LOOK[toast.tone];

  // Errors stay until they are read. Anything with an undo gets more time.
  useEffect(() => {
    if (held || toast.tone === 'error') return;
    const timer = setTimeout(onDismiss, toast.action ? 30_000 : 7_000);
    return () => clearTimeout(timer);
    // onDismiss is recreated on each render and must not restart the timer
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [held, toast]);

  return (
    <div
      data-toast={toast.id}
      className="toast-in pointer-events-auto flex items-start gap-3 rounded-panel bg-raised p-3 shadow-float"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <Icon className={cn('mt-1 size-5 shrink-0', className)} aria-hidden />
      <div className="min-w-0 flex-1 py-1">
        <p className="break-words">{toast.message}</p>
        {toast.detail && <p className="mt-0.5 text-sm break-words whitespace-pre-line text-ink-3"><bdi>{toast.detail}</bdi></p>}
        {toast.href && (
          <Link to={toast.href} onClick={onDismiss} className="mt-1 inline-block font-medium underline underline-offset-3">
            {toast.linkText}
          </Link>
        )}
      </div>
      {toast.action && (
        <Button
          size="sm"
          onClick={() => {
            onDismiss();
            toast.action?.run();
          }}
        >
          {toast.action.label}
        </Button>
      )}
      <IconButton size="sm" label={t('ui.dismiss')} onClick={onDismiss}>
        <XMarkIcon />
      </IconButton>
    </div>
  );
}
