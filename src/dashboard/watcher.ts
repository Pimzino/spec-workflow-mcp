import { EventEmitter } from 'events';
import { relative } from 'path';
import { PathUtils } from '../core/path-utils.js';
import { SpecParser } from '../core/parser.js';
import { SteeringStatus } from '../types.js';
import { type FSWatcher, watchFiles } from './watch-files.js';

interface SpecWatcherEvents {
  change: [{ name: string }];
  'task-update': [{ specName: string }];
  'log-update': [{ specName: string }];
  'steering-change': [{ steeringStatus: SteeringStatus }];
}

/** Reports changes to the spec and steering documents of one project. */
export class SpecWatcher extends EventEmitter<SpecWatcherEvents> {
  private watcher?: FSWatcher;

  constructor(private readonly projectPath: string, private readonly parser: SpecParser) {
    super();
  }

  async start(): Promise<void> {
    this.watcher = await watchFiles([
      PathUtils.getSpecPath(this.projectPath, ''),
      PathUtils.getSteeringPath(this.projectPath)
    ], '.md');
    this.watcher.on('add', path => this.report(path, true));
    this.watcher.on('change', path => this.report(path, true));
    this.watcher.on('unlink', path => this.report(path, false));
  }

  async stop(): Promise<void> {
    this.removeAllListeners();
    await this.watcher?.close();
    this.watcher = undefined;
  }

  private async report(path: string, exists: boolean): Promise<void> {
    // Such as specs/user-auth/tasks.md
    const [folder, name, document] = relative(PathUtils.getWorkflowRoot(this.projectPath), path).split(/[\\/]/);
    try {
      if (folder === 'steering') {
        this.emit('steering-change', { steeringStatus: await this.parser.getProjectSteeringStatus() });
      } else if (folder === 'specs' && document) {
        this.emit('change', { name });
        if (document === 'tasks.md' && exists) this.emit('task-update', { specName: name });
        if (document === 'Implementation Logs') this.emit('log-update', { specName: name });
      }
    } catch (error) {
      console.error(`Error handling the change of ${path}:`, error);
    }
  }
}
