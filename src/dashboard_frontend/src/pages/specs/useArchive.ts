import { useTranslation } from 'react-i18next';
import { useApi } from '../../api/ApiProvider';
import type { SpecSummary } from '../../api/types';
import { useNotifications } from '../../notifications/NotificationProvider';

/** Archives or restores specs and always says what happened, with the reason of the server when it refuses. */
export function useArchive() {
  const { t } = useTranslation();
  const { archiveSpec, unarchiveSpec, reloadAll } = useApi();
  const { toast } = useNotifications();

  const restore = async (names: string[]) => {
    let done = true;
    for (const name of names) {
      const result = await unarchiveSpec(name);
      if (result.ok) continue;
      done = false;
      toast({ tone: 'error', message: t('specs.restoreFailed', { name }), detail: result.error });
    }
    await reloadAll();
    return done;
  };

  const archive = async (specs: SpecSummary[]) => {
    const done: string[] = [];
    const renamed: string[] = [];
    for (const spec of specs) {
      const result = await archiveSpec(spec.name);
      if (!result.ok) {
        toast({ tone: 'error', message: t('specs.archiveFailed', { name: spec.displayName }), detail: result.error });
        continue;
      }
      const archivedName = result.data?.archivedName ?? spec.name;
      done.push(archivedName);
      if (archivedName !== spec.name) renamed.push(archivedName);
    }
    if (done.length) {
      toast({
        tone: 'success',
        message: done.length === 1 ? t('specs.archivedOne', { name: specs[0]?.displayName }) : t('specs.archivedMany', { count: done.length }),
        detail: renamed.length ? t('specs.archivedAs', { name: renamed.join(', ') }) : undefined,
        action: { label: t('ui.undo'), run: () => void restore(done) },
      });
    }
    await reloadAll();
    return done.length > 0;
  };

  return {
    archive,
    restore: (specs: SpecSummary[]) => restore(specs.map((s) => s.name)),
  };
}
