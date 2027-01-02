import type { i18n } from 'i18next';
import * as vscode from 'vscode';
import { UserError } from '../../../src/core/errors';
import type { ProjectState, Review, SpecRef } from '../shared/protocol';
import { chooseLanguage, createTexts } from './i18n';
import { showError } from './messages';
import { Project, resolveFolder } from './project';
import { fileKey } from './unsaved';
import { findWatched } from './watched';

const EMPTY: ProjectState = { folder: null, specs: [], archived: [], reviews: [], steering: [], selected: null };
const SELECTED = 'selectedSpec';
/** A copied project has the same review IDs. */
const noteKey = ({ folder }: Project, review: string) => `note:${JSON.stringify([folder, review])}`;
/** The code for reviews tells its errors apart by status. The dashboard shows these texts as well. */
const REVIEW_ERRORS: Record<number, string> = {
  404: 'review.notFound',
  409: 'host.reviewChanged',
  410: 'review.missing',
  412: 'host.reviewChanged',
  415: 'review.refused',
  422: 'host.decided',
  423: 'review.unreadable',
};
/** Agents write several files at once. */
const SETTLE_MS = 200;

/** The project of this window: which folder it is, what is in it now, and which language to use. */
export class Session implements vscode.Disposable {
  project: Project | null = null;
  state = EMPTY;
  /** The project that `state` was read from. */
  private source: Project | null = null;
  texts: i18n = createTexts('en');
  private selected: SpecRef | null;
  private readonly changed = new vscode.EventEmitter<{ before: ProjectState | null; now: ProjectState }>();
  private readonly languageChanged = new vscode.EventEmitter<void>();
  /** `before` is null for the first read of a folder. Then nothing in `now` is news. */
  readonly onDidChange = this.changed.event;
  readonly onDidChangeLanguage = this.languageChanged.event;
  private readonly subscriptions: vscode.Disposable[] = [this.changed, this.languageChanged];
  private watchers: vscode.Disposable[] = [];
  private timer?: NodeJS.Timeout;
  private reading?: Promise<void>;
  private readAgain = false;
  /** Reviews that come back because of what the person is doing here. */
  private readonly returning = new Set<(review: Review) => boolean>();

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
        const isOpen = (vscode.workspace.workspaceFolders ?? []).some(({ uri }) => fileKey(uri.fsPath) === fileKey(folder));
        this.project = new Project(folder, setting.trim() !== '', isOpen);
        await this.watch(this.project);
      }
    } catch (error) {
      this.showError(error);
    }
    this.state = EMPTY;
    await this.refresh();
  }

  private async watch(project: Project): Promise<void> {
    const watched = await findWatched(project.folder, vscode.workspace.getWorkspaceFolder(vscode.Uri.file(project.folder)) !== undefined);
    // Another folder was chosen in the meantime
    if (project !== this.project) return;
    for (const { base, glob } of watched) {
      const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(base), glob));
      const later = () => {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => void this.refresh(), SETTLE_MS);
      };
      this.watchers.push(watcher, watcher.onDidCreate(later), watcher.onDidChange(later), watcher.onDidDelete(later));
    }
  }

  /** Reads everything again. Calls during a read lead to one more read, so the last change is never missed. */
  refresh(): Promise<void> {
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
          const before = project === this.source ? this.state : null;
          this.source = project;
          this.state = now;
          this.changed.fire({ before, now });
        } catch (error) {
          this.showError(error);
        }
      } while (this.readAgain);
    })().finally(() => (this.reading = undefined));
    return this.reading;
  }

  /** Does what a person asked for. The result is not news to them, nor are the reviews that it makes pending again. */
  async own(action: () => Promise<unknown>, isOurs: (review: Review) => boolean = () => false): Promise<void> {
    this.returning.add(isOurs);
    try {
      await action();
      await this.refresh();
    } finally {
      this.returning.delete(isOurs);
    }
  }

  get isOwn(): boolean {
    return this.returning.size > 0;
  }

  isReturning = (review: Review): boolean => [...this.returning].some((isOurs) => isOurs(review));

  async select(ref: SpecRef | null): Promise<void> {
    this.selected = ref;
    await this.memory.update(SELECTED, ref);
    await this.refresh();
  }

  /** What somebody wrote to the agent about a review and did not send yet. As in the dashboard, it outlives the window. */
  getNote(project: Project, review: string): string {
    return this.memory.get(noteKey(project, review), '');
  }

  setNote(project: Project, review: string, text: string): void {
    void this.memory.update(noteKey(project, review), text || undefined);
  }

  /** In the language of the person. */
  explain({ text, statusCode, message }: UserError): string {
    if (text) return this.t(...text);
    const key = REVIEW_ERRORS[statusCode];
    return key ? this.t(key) : message;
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
    const message = error instanceof UserError ? this.explain(error) : this.t(known ? 'host.fileMissing' : 'host.failed');
    void showError(message, ...(known ? [] : [show])).then((choice) => choice === show && this.log.show());
  }

  dispose(): void {
    clearTimeout(this.timer);
    [...this.subscriptions, ...this.watchers].forEach((item) => item.dispose());
  }
}
