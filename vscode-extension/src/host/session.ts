import { realpath } from 'fs/promises';
import { join } from 'path';
import type { i18n } from 'i18next';
import * as vscode from 'vscode';
import { UserError } from '../../../src/core/errors';
import type { ProjectState, SpecRef } from '../shared/protocol';
import { chooseLanguage, createTexts } from './i18n';
import { showError } from './messages';
import { Project, resolveFolder } from './project';

const EMPTY: ProjectState = { folder: null, specs: [], archived: [], reviews: [], steering: [], selected: null };
const SELECTED = 'selectedSpec';
/** Agents write several files at once. */
const SETTLE_MS = 200;

/** The project of this window: which folder it is, what is in it now, and which language to use. */
export class Session implements vscode.Disposable {
  project: Project | null = null;
  state = EMPTY;
  texts: i18n = createTexts('en');
  private selected: SpecRef | null;
  private readonly changed = new vscode.EventEmitter<{ before: ProjectState | null; now: ProjectState }>();
  private readonly languageChanged = new vscode.EventEmitter<void>();
  /** `before` is null after the folder or the language changed. Then nothing in `now` is news. */
  readonly onDidChange = this.changed.event;
  readonly onDidChangeLanguage = this.languageChanged.event;
  private readonly subscriptions: vscode.Disposable[] = [this.changed, this.languageChanged];
  private watchers: vscode.Disposable[] = [];
  private timer?: NodeJS.Timeout;
  private reading?: Promise<void>;
  private readAgain = false;

  constructor(
    private readonly memory: vscode.Memento,
    private readonly log: vscode.LogOutputChannel,
  ) {
    this.selected = memory.get<SpecRef | null>(SELECTED, null);
    this.applyLanguage();
    this.subscriptions.push(
      vscode.workspace.onDidChangeWorkspaceFolders(() => void this.open()),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration('specWorkflow.language')) {
          this.applyLanguage();
          this.languageChanged.fire();
        }
        if (event.affectsConfiguration('specWorkflow.workflowRoot')) void this.open();
      }),
    );
  }

  t = (key: string, values?: Record<string, unknown>): string => this.texts.t(key, values ?? {});

  private applyLanguage(): void {
    const setting = vscode.workspace.getConfiguration('specWorkflow').get('language', 'auto');
    this.texts = createTexts(chooseLanguage(setting, vscode.env.language));
  }

  /** Reads the project folder from the settings and starts to watch it. */
  async open(): Promise<void> {
    const workspaceFolder = vscode.workspace.workspaceFolders?.[0]?.uri;
    const setting = vscode.workspace.getConfiguration('specWorkflow', workspaceFolder).get('workflowRoot', '');
    this.watchers.splice(0).forEach((watcher) => watcher.dispose());
    this.project = null;
    try {
      const folder = resolveFolder(setting, workspaceFolder?.fsPath);
      if (folder) {
        this.project = new Project(folder, setting.trim() !== '');
        await this.watch(folder);
      }
    } catch (error) {
      this.showError(error);
    }
    this.state = EMPTY;
    await this.refresh(true);
  }

  private async watch(folder: string): Promise<void> {
    // The editor does not follow links, and a team may share .spec-workflow that way
    const root = join(folder, '.spec-workflow');
    const target = await realpath(root).catch(() => root);
    const patterns = [new vscode.RelativePattern(vscode.Uri.file(folder), '.spec-workflow/**')];
    if (target !== root) patterns.push(new vscode.RelativePattern(vscode.Uri.file(target), '**'));
    for (const pattern of patterns) {
      const watcher = vscode.workspace.createFileSystemWatcher(pattern);
      const later = () => {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => void this.refresh(), SETTLE_MS);
      };
      this.watchers.push(watcher, watcher.onDidCreate(later), watcher.onDidChange(later), watcher.onDidDelete(later));
    }
  }

  /** Reads everything again. Calls during a read lead to one more read, so the last change is never missed. */
  refresh(silent = false): Promise<void> {
    if (this.reading) {
      this.readAgain = true;
      return this.reading;
    }
    this.reading = (async () => {
      do {
        this.readAgain = false;
        const { project } = this;
        try {
          const now = project ? await project.getState(this.selected) : EMPTY;
          if (project !== this.project) {
            this.readAgain = true;
            continue;
          }
          const before = silent ? null : this.state;
          silent = false;
          this.state = now;
          this.changed.fire({ before, now });
        } catch (error) {
          this.showError(error);
        }
      } while (this.readAgain);
    })().finally(() => (this.reading = undefined));
    return this.reading;
  }

  async select(ref: SpecRef | null): Promise<void> {
    this.selected = ref;
    await this.memory.update(SELECTED, ref);
    await this.refresh();
  }

  /** Runs something a person asked for, and tells them when it does not work. */
  async run(action: (project: Project) => Promise<unknown>): Promise<void> {
    try {
      if (this.project) await action(this.project);
    } catch (error) {
      this.showError(error);
    }
  }

  private showError(error: unknown): void {
    this.log.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
    const known = error instanceof UserError || (error instanceof Error && 'code' in error && error.code === 'ENOENT');
    const show = this.t('host.showLog');
    const message = error instanceof UserError ? error.message : this.t(known ? 'host.fileMissing' : 'host.failed');
    void showError(message, ...(known ? [] : [show])).then((choice) => choice === show && this.log.show());
  }

  dispose(): void {
    clearTimeout(this.timer);
    [...this.subscriptions, ...this.watchers].forEach((item) => item.dispose());
  }
}
