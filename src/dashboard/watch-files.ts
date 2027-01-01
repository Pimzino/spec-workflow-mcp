import { watch } from 'fs';
import { stat } from 'fs/promises';
import chokidar, { type ChokidarOptions, type FSWatcher } from 'chokidar';
import { hasCode } from '../core/errors.js';
import { PathUtils } from '../core/path-utils.js';

export type { FSWatcher };

/**
 * Watches a file, or all files with one extension below a folder. Files that are there already are not reported.
 * With `bases`, it looks at each path when it finds it, and leaves out what leads to another place.
 */
export async function watchFiles(path: string, extension: string, { bases, ...options }: ChokidarOptions & { bases?: string[] } = {}): Promise<FSWatcher> {
  const watcher = chokidar.watch(path, {
    ignored: (found, stats) => (stats?.isFile() === true && !found.endsWith(extension)) || (bases !== undefined && PathUtils.leadsOutside(found, bases)),
    ignoreInitial: true,
    ignorePermissionErrors: true,
    // Report a file once it is complete
    awaitWriteFinish: { stabilityThreshold: 200, pollInterval: 50 },
    ...options
  });
  // An EventEmitter without an error listener would stop the process
  watcher.on('error', error => console.error('File watcher error:', error));
  await new Promise<void>(resolve => {
    watcher.once('ready', resolve);
    watcher.once('error', () => resolve());
  });
  return watcher;
}

export const isFolder = (path: string) => stat(path).then(stats => stats.isDirectory(), () => false);

/**
 * Watches all files with one extension below folders that come and go. It never watches for a missing folder:
 * on macOS that can miss the folder when it appears, and then stay blind for it. A folder outside `bases` counts as missing.
 */
export class FolderWatch {
  private readonly watchers = new Map<string, FSWatcher>();
  private readonly refused = new Set<string>();

  constructor(
    private readonly folders: string[],
    private readonly bases: string[],
    private readonly extension: string,
    private readonly report: (path: string, exists: boolean) => void
  ) {}

  /** Starts with folders that appeared and stops with those that are gone. Says whether there were any. */
  async update(): Promise<boolean> {
    let changed = false;
    for (const folder of this.folders) {
      const exists = await this.mayWatch(folder);
      const watcher = this.watchers.get(folder);
      if (exists === Boolean(watcher)) continue;
      changed = true;
      if (watcher) {
        this.watchers.delete(folder);
        await watcher.close();
      } else {
        const started = await watchFiles(folder, this.extension, { bases: this.bases });
        this.watchers.set(folder, started);
        for (const event of ['add', 'change', 'unlink'] as const) started.on(event, path => this.report(path, event !== 'unlink'));
      }
    }
    // On macOS, Node.js starts to listen a moment later, in another thread, and what happens before that is lost.
    // To close a watch, it waits for that thread, so after this line nothing is missed.
    if (changed && process.platform === 'darwin') watch('/').close();
    return changed;
  }

  private async mayWatch(folder: string): Promise<boolean> {
    try {
      const path = await PathUtils.resolveRealPathWithinBases(folder, this.bases);
      this.refused.delete(folder);
      return await isFolder(path);
    } catch (error) {
      if (!hasCode(error, 'ENOENT') && !this.refused.has(folder)) {
        // The rest of the project still works without it
        console.error(PathUtils.describeRefusedFolder(folder, error));
        this.refused.add(folder);
      }
      return false;
    }
  }

  async close(): Promise<void> {
    const watchers = [...this.watchers.values()];
    this.watchers.clear();
    await Promise.all(watchers.map(watcher => watcher.close()));
  }
}
