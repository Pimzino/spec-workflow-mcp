import { EventEmitter } from 'events';
import { relative } from 'path';
import { PathUtils } from '../core/path-utils.js';
import { SpecParser } from '../core/parser.js';
import { SteeringStatus } from '../types.js';
import { FolderWatch } from './watch-files.js';

interface SpecWatcherEvents {
  change: [{ name: string }];
  'task-update': [{ specName: string }];
  'log-update': [{ specName: string }];
  'steering-change': [{ steeringStatus: SteeringStatus }];
}

/** Reports changes to the spec and steering documents of one project. */
export class SpecWatcher extends EventEmitter<SpecWatcherEvents> {
  private readonly watch: FolderWatch;

  constructor(private readonly projectPath: string, private readonly parser: SpecParser) {
    super();
    this.watch = new FolderWatch(
      [PathUtils.getSpecPath(projectPath, ''), PathUtils.getSteeringPath(projectPath)], PathUtils.getProjectBases(projectPath), '.md',
      (path, exists) => void this.report(path, exists)
    );
  }

  /** Also call it later, for folders that appeared or went away. Says whether there were any. */
  start(): Promise<boolean> {
    return this.watch.update();
  }

  async stop(): Promise<void> {
    this.removeAllListeners();
    await this.watch.close();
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
