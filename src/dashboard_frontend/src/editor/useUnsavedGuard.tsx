import { useEffect, type ReactNode } from 'react';
import { useBlocker } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';

/** Asks before unsaved text is lost: on a link, the back button, a reload and a closed tab. */
export function useUnsavedGuard(dirty: boolean): ReactNode {
  const { t } = useTranslation();
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (!dirty) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', ask);
    return () => removeEventListener('beforeunload', ask);
  }, [dirty]);

  const stay = () => blocker.reset?.();
  return (
    <Dialog
      open={blocker.state === 'blocked'}
      onClose={stay}
      title={t('editor.discardTitle')}
      description={t('editor.discardBody')}
      footer={
        <>
          <Button variant="danger-quiet" onClick={() => blocker.proceed?.()}>
            {t('editor.discard')}
          </Button>
          <Button variant="primary" onClick={stay}>
            {t('editor.keepEditing')}
          </Button>
        </>
      }
    />
  );
}
