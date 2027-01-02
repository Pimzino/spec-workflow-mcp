import { useLayoutEffect, useRef, useSyncExternalStore, type ReactNode, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '../lib/cn';

/** At the end of the window, for the messages and what belongs below them. */
export const MESSAGES = 'pointer-events-none fixed end-4 z-40 w-[min(24rem,calc(100vw-2rem))]';

export function MessageRegion({ children, ref }: { children?: ReactNode; ref?: Ref<HTMLElement> }) {
  const { t } = useTranslation();
  return (
    <section ref={ref} aria-label={t('notify.region')} aria-live="polite" className="flex flex-col gap-2 not-empty:mb-2">
      {children}
    </section>
  );
}

const inDialogs: HTMLElement[] = [];
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
/** The region of the dialog on top. */
export const useDialogRegion = () => useSyncExternalStore(subscribe, () => inDialogs.at(-1));

/**
 * While a modal dialog is open, the browser makes everything outside it inert, so the messages appear in the dialog.
 * The region is there before the first message, because screen readers announce only what is added to it.
 */
export function DialogMessages() {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const region = ref.current!;
    inDialogs.push(region);
    tell();
    return () => {
      inDialogs.splice(inDialogs.indexOf(region), 1);
      tell();
    };
  }, []);
  return (
    <div className={cn(MESSAGES, 'bottom-4')}>
      <MessageRegion ref={ref} />
    </div>
  );
}
