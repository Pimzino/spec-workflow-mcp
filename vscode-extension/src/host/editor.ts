import { resolve } from 'path';
import * as vscode from 'vscode';
import type { Decision } from '../shared/protocol';
import { type Selection, select } from '../../../src/dashboard_frontend/src/lib/anchor';
import { type ReviewComment, locate } from './comments';
import { ask, showInfo } from './messages';
import { decide, type Reader } from './reviews';
import type { Session } from './session';

class Note implements vscode.Comment {
  body: string | vscode.MarkdownString;
  mode = vscode.CommentMode.Preview;
  readonly contextValue = 'saved';
  readonly timestamp?: Date;

  constructor(
    readonly saved: ReviewComment,
    readonly author: vscode.CommentAuthorInformation,
    readonly thread: vscode.CommentThread,
  ) {
    this.body = plain(saved.comment);
    const time = Date.parse(saved.timestamp);
    if (time) this.timestamp = new Date(time);
  }
}

/** Long enough to rule out that a document only flashed up. The dashboard waits as long. */
const SEEN_MS = 800;

/** The editor may show other line endings than the file has, and never shows a byte order mark. */
const comparable = (text: string) => text.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n');

/** Commands can be called by anybody. Those for a comment only accept what the comment view hands over. */
function isReply(value: unknown): value is vscode.CommentReply {
  const { thread, text } = (value ?? {}) as Partial<vscode.CommentReply>;
  return typeof text === 'string' && thread?.uri instanceof vscode.Uri;
}

/** Comments come from files, so they are shown as they are: no links, no images, no commands. */
function plain(text: string): vscode.MarkdownString {
  return new vscode.MarkdownString().appendText(text);
}

interface OpenReview {
  id: string;
  title: string;
  path: string;
  comments: ReviewComment[];
  threads: vscode.CommentThread[];
}

/** Documents under review in the editor: comments next to the text, and commands for the decision. */
export class ReviewEditor implements Reader, vscode.Disposable {
  private readonly controller = vscode.comments.createCommentController('spec-workflow', 'Spec Workflow');
  private readonly highlight = vscode.window.createTextEditorDecorationType({
    backgroundColor: new vscode.ThemeColor('specWorkflow.commentedText'),
    overviewRulerColor: new vscode.ThemeColor('specWorkflow.commentedText'),
  });
  private readonly reviews = new Map<string, OpenReview>();
  /** The text of each review that was last on screen. */
  private readonly seen = new Map<string, string>();
  /** What was selected when the comment field was opened. The agent may change the file while somebody types. */
  private pending?: { path: string; start: vscode.Position; selection: Selection };
  private last?: vscode.TextEditor;
  private timer?: NodeJS.Timeout;
  private updates = 0;
  private readonly subscriptions: vscode.Disposable[];

  constructor(private readonly session: Session) {
    this.controller.options = { prompt: session.t('review.addComment'), placeHolder: session.t('review.commentPlaceholder') };
    this.allowComments();
    const command = (id: string, action: (argument: unknown) => unknown) => vscode.commands.registerCommand(`spec-workflow.${id}`, action);
    this.subscriptions = [
      this.controller,
      this.highlight,
      session.onDidChange(() => void this.update()),
      vscode.workspace.onDidOpenTextDocument(() => void this.update()),
      vscode.window.onDidChangeActiveTextEditor(() => this.show()),
      vscode.window.onDidChangeVisibleTextEditors(() => this.show()),
      vscode.workspace.onDidChangeTextDocument(({ document }) => this.follow(document)),
      command('approveFromEditor', () => this.decideHere('approve')),
      command('rejectFromEditor', () => this.decideHere('reject')),
      command('requestRevisionFromEditor', () => this.decideHere('needs-revision')),
      command('showApprovalActions', () => this.chooseAction()),
      command('addCommentToSelection', () => this.startComment()),
      command('saveComment', (reply: unknown) => isReply(reply) && this.add(reply)),
      command('editComment', (note: unknown) => note instanceof Note && this.setMode(note, vscode.CommentMode.Editing)),
      command('cancelEditComment', (note: unknown) => note instanceof Note && this.setMode(note, vscode.CommentMode.Preview)),
      command('saveEditedComment', (note: unknown) => note instanceof Note && this.change(note)),
      command('deleteComment', (note: unknown) => note instanceof Note && this.remove(note)),
    ];
  }

  /** VS Code asks once per file where comments are allowed, and again when the provider is another one. */
  private allowComments(): void {
    this.controller.commentingRangeProvider = {
      provideCommentingRanges: (document) => (this.find(document) ? [new vscode.Range(0, 0, Math.max(0, document.lineCount - 1), 0)] : []),
    };
  }

  hasSeen = (id: string, content: string): boolean => this.seen.get(id) === comparable(content);

  /** Opens the document of a review. */
  async open(id: string): Promise<void> {
    await this.session.run(async (project) => {
      const { path } = await project.getReview(id);
      await vscode.window.showTextDocument(vscode.Uri.file(path), { preview: false });
      await this.update();
    });
  }

  private find(document: vscode.TextDocument | undefined): OpenReview | undefined {
    return document?.uri.scheme === 'file' ? this.reviews.get(key(document.uri.fsPath)) : undefined;
  }

  /** The document in use. A comment field is an editor of its own, but it belongs to the document behind it. */
  private get activeEditor(): vscode.TextEditor | undefined {
    const editor = vscode.window.activeTextEditor;
    if (editor && editor.document.uri.scheme !== 'comment') this.last = editor;
    else if (this.last && !vscode.window.visibleTextEditors.includes(this.last)) this.last = undefined;
    return this.last;
  }

  private get active(): OpenReview | undefined {
    return this.find(this.activeEditor?.document);
  }

  /** Brings the comments in the editor in line with the files. */
  private async update(): Promise<void> {
    const { project, state } = this.session;
    const run = ++this.updates;
    const current = new Map<string, Omit<OpenReview, 'threads'>>();
    for (const { id } of project ? state.reviews : []) {
      const review = await project!.getReview(id).catch(() => null);
      // The newest request counts when there are two for one file
      if (review) current.set(key(review.path), review);
    }
    // A newer update has the better answer
    if (run !== this.updates) return;
    const known = [...this.reviews.keys()].join('\n');
    for (const [path, review] of this.reviews) {
      const next = current.get(path);
      if (next?.id === review.id && JSON.stringify(next.comments) === JSON.stringify(review.comments)) continue;
      review.threads.forEach((thread) => thread.dispose());
      this.reviews.delete(path);
    }
    for (const [path, review] of current) {
      const document = vscode.workspace.textDocuments.find((open) => open.uri.scheme === 'file' && key(open.uri.fsPath) === path);
      if (this.reviews.has(path)) continue;
      // Positions need the text. Until the document is open, only the review itself is known.
      if (document) this.reviews.set(path, { ...review, threads: review.comments.map((comment) => this.createThread(document, comment)) });
    }
    if ([...this.reviews.keys()].join('\n') !== known) this.allowComments();
    this.show();
  }

  private createThread(document: vscode.TextDocument, comment: ReviewComment): vscode.CommentThread {
    const thread = this.controller.createCommentThread(document.uri, rangeOf(document, comment), []);
    thread.collapsibleState = vscode.CommentThreadCollapsibleState.Collapsed;
    this.fill(thread, comment);
    return thread;
  }

  private fill(thread: vscode.CommentThread, comment: ReviewComment): void {
    thread.comments = [new Note(comment, { name: this.session.t('review.comment') }, thread)];
    thread.canReply = false;
    thread.label = this.session.t('review.comment');
  }

  /** Moves the comments along when the text around them changes. */
  private follow(document: vscode.TextDocument): void {
    const review = this.find(document);
    if (!review) return;
    review.threads.forEach((thread, i) => {
      const comment = review.comments[i];
      if (comment) thread.range = rangeOf(document, comment);
    });
    this.show();
  }

  /** Remembers what is on screen, once it has been there for a moment. */
  private noteSeen(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      for (const { document } of vscode.window.visibleTextEditors) {
        const review = this.find(document);
        if (review && !document.isDirty) this.seen.set(review.id, comparable(document.getText()));
      }
    }, SEEN_MS);
  }

  /** Marks the commented text, and tells the menus whether this file is under review. */
  private show(): void {
    this.noteSeen();
    void vscode.commands.executeCommand('setContext', 'specWorkflow.inReview', this.active !== undefined);
    for (const editor of vscode.window.visibleTextEditors) {
      const threads = this.find(editor.document)?.threads ?? [];
      editor.setDecorations(this.highlight, threads.flatMap((thread) => (thread.range && !thread.range.isEmpty ? [thread.range] : [])));
    }
  }

  private async decideHere(decision: Decision): Promise<void> {
    const review = this.active;
    if (review) await decide(this.session, [review.id], decision, this);
    else this.explain();
  }

  private explain(): void {
    void showInfo(this.session.t('host.notInReview'));
  }

  private async chooseAction(): Promise<void> {
    const review = this.active;
    if (!review) return this.explain();
    const { t } = this.session;
    const choice = await vscode.window.showQuickPick(
      [
        { label: `$(check) ${t('review.approve')}`, run: () => this.decideHere('approve') },
        { label: `$(edit) ${t('review.requestChanges')}`, run: () => this.decideHere('needs-revision') },
        { label: `$(close) ${t('review.reject')}`, run: () => this.decideHere('reject') },
        { label: `$(comment) ${t('review.addComment')}`, run: () => this.startComment() },
      ],
      { title: review.title },
    );
    await choice?.run();
  }

  private async startComment(): Promise<void> {
    const editor = this.activeEditor;
    if (!editor || !this.active) return this.explain();
    const { document, selection } = editor;
    const range = selection.isEmpty ? document.lineAt(selection.active.line).range : selection;
    this.pending = { path: key(document.uri.fsPath), start: range.start, selection: select(document.getText(), { start: document.offsetAt(range.start), end: document.offsetAt(range.end) }) };
    await vscode.commands.executeCommand('workbench.action.addComment');
  }

  private async add({ thread, text }: vscode.CommentReply): Promise<void> {
    const document = await vscode.workspace.openTextDocument(thread.uri);
    const review = this.find(document);
    if (!review || !text.trim()) return;
    let range = thread.range ?? new vscode.Range(0, 0, 0, 0);
    // The plus sign next to a line number stands for the whole line
    if (range.isEmpty) range = document.lineAt(range.start.line).range;
    const started = this.pending;
    this.pending = undefined;
    const isStarted = started?.path === key(document.uri.fsPath) && started.start.line === range.start.line;
    const selection = isStarted ? started.selection : select(document.getText(), { start: document.offsetAt(range.start), end: document.offsetAt(range.end) });
    const comment: ReviewComment = {
      id: `comment_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
      type: 'general',
      comment: text.trim(),
      timestamp: new Date().toISOString(),
    };
    if (selection.selectedText.trim()) {
      Object.assign(comment, { type: 'selection', ...selection });
      const place = locate(comment, document.getText());
      if (place) Object.assign(comment, { startOffset: place.start, endOffset: place.end });
      comment.lineNumber = document.positionAt(comment.startOffset!).line + 1;
    }
    await this.save(review, (current) => [...current, comment], () => {
      this.fill(thread, comment);
      thread.range = rangeOf(document, comment);
      review.threads.push(thread);
    });
  }

  private setMode(note: Note, mode: vscode.CommentMode): void {
    note.mode = mode;
    note.body = mode === vscode.CommentMode.Editing ? note.saved.comment : plain(note.saved.comment);
    note.thread.comments = [note];
  }

  private async change(note: Note): Promise<void> {
    const review = this.reviews.get(key(note.thread.uri.fsPath));
    const text = (typeof note.body === 'string' ? note.body : note.body.value).trim();
    if (!review || !text) return;
    const changed = { ...note.saved, comment: text, timestamp: new Date().toISOString() };
    await this.save(review, (current) => current.map((comment) => (comment.id === changed.id ? changed : comment)), () => this.fill(note.thread, changed));
  }

  private async remove(note: Note): Promise<void> {
    const review = this.reviews.get(key(note.thread.uri.fsPath));
    if (!review) return;
    const { t } = this.session;
    const confirm = t('review.deleteComment');
    if ((await ask(`${confirm}?`, note.saved.comment.slice(0, 200), confirm)) !== confirm) return;
    await this.save(review, (current) => current.filter((comment) => comment.id !== note.saved.id), () => {
      note.thread.dispose();
      review.threads = review.threads.filter((thread) => thread !== note.thread);
    });
  }

  private async save(review: OpenReview, change: (current: ReviewComment[]) => ReviewComment[], done: () => void): Promise<void> {
    await this.session.run(async (project) => {
      const expected = change(review.comments);
      const saved = await project.changeComments(review.id, change);
      done();
      // When another window added comments, the refresh draws all of them again
      if (JSON.stringify(saved) === JSON.stringify(expected)) review.comments = saved;
      await this.session.refresh();
    });
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.reviews.forEach((review) => review.threads.forEach((thread) => thread.dispose()));
    this.subscriptions.forEach((item) => item.dispose());
  }
}

function rangeOf(document: vscode.TextDocument, comment: ReviewComment): vscode.Range {
  const place = locate(comment, document.getText());
  return place ? new vscode.Range(document.positionAt(place.start), document.positionAt(place.end)) : new vscode.Range(0, 0, 0, 0);
}

/** Windows and macOS do not tell upper and lower case apart. */
function key(path: string): string {
  const absolute = resolve(path);
  return process.platform === 'linux' ? absolute : absolute.toLowerCase();
}
