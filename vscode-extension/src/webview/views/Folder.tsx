import { useTranslation } from 'react-i18next';
import type { ProjectState } from '../../shared/protocol';
import { send } from '../vscode';

export function FolderButtons({ custom }: { custom: boolean }) {
  const { t } = useTranslation();
  return (
    <div className="buttons">
      <button type="button" className="secondary" onClick={() => send({ type: 'choose-folder' })}>
        {t('folder.choose')}
      </button>
      {custom && (
        <button type="button" className="secondary" onClick={() => send({ type: 'reset-folder' })}>
          {t('folder.reset')}
        </button>
      )}
    </div>
  );
}

/** Shown instead of everything else when there is nothing to show. */
export function Folder({ folder }: { folder: ProjectState['folder'] }) {
  const { t } = useTranslation();
  return (
    <main className="empty start">
      <p>{t('folder.none')}</p>
      {folder && <code>{folder.path}</code>}
      <p className="quiet">{t('folder.noneHint')}</p>
      <FolderButtons custom={folder?.custom ?? false} />
      <button type="button" className="secondary" onClick={() => send({ type: 'open-setup' })}>
        {t('connect.title')}
      </button>
    </main>
  );
}
