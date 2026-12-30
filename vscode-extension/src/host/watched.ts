import { realpath } from 'fs/promises';
import { join } from 'path';

/** The folders in .spec-workflow that are read here. */
const FOLDERS = ['specs', 'archive', 'approvals', 'steering'];

export interface Watched {
  base: string;
  glob: string;
}

/** What to watch for the project in `folder`. `isOpen` says that VS Code watches that folder anyway. */
export async function findWatched(folder: string, isOpen: boolean): Promise<Watched[]> {
  const root = join(folder, '.spec-workflow');
  const target = await realpath(root).catch(() => root);
  const isLink = target !== join(await realpath(folder).catch(() => folder), '.spec-workflow');
  const found: Watched[] = isOpen ? [{ base: folder, glob: '.spec-workflow/**' }] : [];
  // VS Code does not follow links, and a team may share .spec-workflow that way
  if (isLink) {
    for (const name of FOLDERS) {
      const base = join(target, name);
      // A link in there can lead anywhere, and is not read either
      if ((await realpath(base).catch(() => base)) === base) found.push({ base, glob: '**' });
    }
  } else if (!isOpen) found.push({ base: root, glob: '**' });
  return found;
}
