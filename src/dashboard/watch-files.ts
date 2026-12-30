import chokidar, { type ChokidarOptions, type FSWatcher } from 'chokidar';

export type { FSWatcher };

/**
 * Watches all files with one extension below some folders, which may not exist yet.
 * Resolves when changes are reported from now on. Files that are there already are not reported.
 */
export async function watchFiles(paths: string | string[], extension: string, options: ChokidarOptions = {}): Promise<FSWatcher> {
  const watcher = chokidar.watch(paths, {
    ignored: (path, stats) => stats?.isFile() === true && !path.endsWith(extension),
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
