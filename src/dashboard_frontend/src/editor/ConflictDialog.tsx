import { lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Skeleton } from '../ui/states';
import type { DocumentVersion } from './MarkdownEditor';

const DiffView = lazy(() => import('../diff/DiffView'));

interface Props {
  disk: DocumentVersion | null;
  mine: string;
  saving: boolean;
  onClose: () => void;
  onOverwrite: () => void;
  onUseDisk: () => void;
}

/** Somebody else, most likely the agent, saved the same file. The user decides which text stays. */
export function ConflictDialog({ disk, mine, saving, onClose, onOverwrite, onUseDisk }: Props) {
  const { t } = useTranslation();
  return (
    <Dialog
      open={disk !== null}
      onClose={onClose}
      width="64rem"
      title={t('editor.conflictTitle')}
      description={t('editor.conflictBody')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('editor.keepEditing')}
          </Button>
          <Button onClick={onUseDisk}>{t('editor.useDisk')}</Button>
          <Button variant="danger" loading={saving} onClick={onOverwrite}>
            {t('editor.overwrite')}
          </Button>
        </>
      }
    >
      <div className="max-h-[55dvh] overflow-y-auto rounded-control border border-line bg-paper">
        <Suspense fallback={<Skeleton className="m-4 h-32" />}>{disk && <DiffView before={disk.content} after={mine} layout="unified" />}</Suspense>
      </div>
    </Dialog>
  );
}
