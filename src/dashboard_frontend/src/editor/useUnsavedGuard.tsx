import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useBlocker } from 'react-router-dom';
import { guardUnsaved } from '../lib/unsaved';
import { DiscardDialog } from '../ui/DiscardDialog';

/**
 * Asks before unsaved text is lost: on a link, the back button, a reload and a closed tab. Everything else that
 * would remove the editor asks through `mayLeave`, or through `ask` when it is part of the editor.
 */
export function useUnsavedGuard(dirty: boolean): { dialog: ReactNode; ask: () => Promise<boolean> } {
  const [answer, setAnswer] = useState<((leave: boolean) => void) | null>(null);
  const allowed = useRef(false);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && !allowed.current && currentLocation.pathname !== nextLocation.pathname);
  const ask = useCallback(async () => {
    const leave = await new Promise<boolean>((resolve) => setAnswer(() => resolve));
    setAnswer(null);
    allowed.current = leave;
    return leave;
  }, []);

  useEffect(() => {
    allowed.current = false;
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', warn);
    const release = guardUnsaved({ ask, reset: () => (allowed.current = false) });
    return () => {
      removeEventListener('beforeunload', warn);
      release();
    };
  }, [dirty, ask]);

  const blocked = blocker.state === 'blocked';
  return {
    ask,
    dialog: (
      <DiscardDialog
        open={blocked || answer !== null}
        onStay={() => (blocked ? blocker.reset() : answer?.(false))}
        onDiscard={() => (blocked ? blocker.proceed() : answer?.(true))}
      />
    ),
  };
}
