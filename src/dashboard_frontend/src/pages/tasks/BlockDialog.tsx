import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ProjectTask } from '../../api/types';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { Field, Textarea } from '../../ui/Field';

/** The reason ends up in tasks.md, where the agent reads it. */
export function BlockDialog({ task, onClose, onBlock }: { task: ProjectTask | null; onClose: () => void; onBlock: (reason?: string) => void }) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  const close = () => {
    setReason('');
    onClose();
  };
  return (
    <Dialog
      open={task !== null}
      onClose={close}
      title={t('tasks.blockTitle', { id: task?.id })}
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            {t('ui.cancel')}
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              onBlock(reason.trim() || undefined);
              close();
            }}
          >
            {t('tasks.markBlocked')}
          </Button>
        </>
      }
    >
      <Field label={t('tasks.blockReason')} hint={t('tasks.blockHint')}>
        {(props) => <Textarea {...props} value={reason} onChange={(e) => setReason(e.target.value)} />}
      </Field>
    </Dialog>
  );
}
