import { useTranslation } from 'react-i18next';
import { Button } from './Button';
import { Dialog } from './Dialog';

/** Nothing that a person typed disappears without this question. */
export function DiscardDialog({ open, onStay, onDiscard }: { open: boolean; onStay: () => void; onDiscard: () => void }) {
  const { t } = useTranslation();
  return (
    <Dialog
      open={open}
      onClose={onStay}
      title={t('editor.discardTitle')}
      description={t('editor.discardBody')}
      footer={
        <>
          <Button variant="danger-quiet" onClick={onDiscard}>
            {t('editor.discard')}
          </Button>
          <Button variant="primary" onClick={onStay}>
            {t('editor.keepEditing')}
          </Button>
        </>
      }
    />
  );
}
