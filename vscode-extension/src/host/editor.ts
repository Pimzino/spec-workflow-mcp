import { resolve } from 'path';
import * as vscode from 'vscode';
import type { Decision } from '../shared/protocol';
import { type ReviewComment, locate } from './comments';
import { decide } from './reviews';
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
export class ReviewEditor implements vscode.Disposable {
  private readonly controller = vscode.comments.createCommentController('spec-workflow', 'Spec Workflow');
  private readonly highlight = vscode.window.createTextEditorDecorationType({
    backgroundColor: new vscode.ThemeColor('specWorkflow.commentedText'),
    overviewRulerColor: new vscode.ThemeColor('specWorkflow.commentedText'),
  });
  private readonly reviews = new Map<string, OpenReview>();
  private readonly subscriptions: vscode.Disposable[];

  constructor(private readonly session: Session) {
    this.controller.options = { prompt: session.t('review.addComment'), placeHolder: session.t('review.commentPlaceholder') };
    this.controller.commentingRangeProvider = {
      provideCommentingRanges: (document) => (this.find(document) ? [new vscode.Range(0, 0, Math.max(0, document.lineCount - 1), 0)] : []),
    };
    const command = (id: string, action: (argument: never) => unknown) => vscode.commands.registerCommand(`spec-workflow.${id}`, action);
    this.subscriptions = [
      this.controller,
      this.highlight,
      session.onDidChange(() => void this.update()),
      vscode.workspace.onDidOpenTextDocument(() => void this.update()),
      vscode.window.onDidChangeActiveTextEditor(() => this.show()),
      vscode.window.onDidChangeVisibleTextEditors(() => this.show()),
      command('approveFromEditor', () => this.decideHere('approve')),
      command('rejectFromEditor', () => this.decideHere('reject')),
      command('requestRevisionFromEditor', () => this.decideHere('needs-revision')),
      command('showApprovalActions', () => this.chooseAction()),
      command('addCommentToSelection', () => this.startComment()),
      command('saveComment', (reply: vscode.CommentReply) => this.add(reply)),
      command('editComment', (note: Note) => this.setMode(note, vscode.CommentMode.Editing)),
      command('cancelEditComment', (note: Note) => this.setMode(note, vscode.CommentMode.Preview)),
      command('saveEditedComment', (note: Note) => this.change(note)),
      command('deleteComment', (note: Note) => this.remove(note)),
    ];
  }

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

  private get active(): OpenReview | undefined {
    return this.find(vscode.window.activeTextEditor?.document);
  }

  /** Brings the comments in the editor in line with the files. */
  private async update(): Promise<void> {
    const { project, state } = this.session;
    const current = new Map<string, Omit<OpenReview, 'threads'>>();
    for (const { id } of project ? state.reviews : []) {
      const review = await project!.getReview(id).catch(() => null);
      // The newest request counts when there are two for one file
      if (review) current.set(key(review.path), review);
    }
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
    this.show();
  }

  private createThread(document: vscode.TextDocument, comment: ReviewComment): vscode.CommentThread {
    const place = locate(comment, document.getText());
    const range = place ? new vscode.Range(document.positionAt(place.start), document.positionAt(place.end)) : new vscode.Range(0, 0, 0, 0);
    const thread = this.controller.createCommentThread(document.uri, range, []);
    this.fill(thread, comment);
    return thread;
  }

  private fill(thread: vscode.CommentThread, comment: ReviewComment): void {
    thread.comments = [new Note(comment, { name: this.session.t('review.comment') }, thread)];
    thread.canReply = false;
    thread.label = this.session.t('review.comment');
    thread.collapsibleState = vscode.CommentThreadCollapsibleState.Collapsed;
  }

  /** Marks the commented text, and tells the menus whether this file is under review. */
  private show(): void {
    void vscode.commands.executeCommand('setContext', 'specWorkflow.inReview', this.active !== undefined);
    for (const editor of vscode.window.visibleTextEditors) {
      const threads = this.find(editor.document)?.threads ?? [];
      editor.setDecorations(this.highlight, threads.flatMap((thread) => (thread.range && !thread.range.isEmpty ? [thread.range] : [])));
    }
  }

  private async decideHere(decision: Decision): Promise<void> {
    const review = this.active;
    if (review) await decide(this.session, [review.id], decision);
    else this.explain();
  }

  private explain(): void {
    void vscode.window.showInformationMessage(this.session.t('host.notInReview'));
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
    if (this.active) await vscode.commands.executeCommand('workbench.action.addComment');
    else this.explain();
  }

  private async add({ thread, text }: vscode.CommentReply): Promise<void> {
    const document = await vscode.workspace.openTextDocument(thread.uri);
    const review = this.find(document);
    if (!review || !text.trim()) return;
    let range = thread.range ?? new vscode.Range(0, 0, 0, 0);
    // The plus sign next to a line number stands for the whole line
    if (range.isEmpty) range = document.lineAt(range.start.line).range;
    const comment: ReviewComment = {
      id: `comment_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
      type: range.isEmpty ? 'general' : 'selection',
      comment: text.trim(),
      timestamp: new Date().toISOString(),
      ...(!range.isEmpty && {
        selectedText: document.getText(range),
        startOffset: document.offsetAt(range.start),
        endOffset: document.offsetAt(range.end),
        lineNumber: range.start.line + 1,
      }),
    };
    await this.save(review, [...review.comments, comment], () => {
      thread.range = range;
      this.fill(thread, comment);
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
    await this.save(review, review.comments.map((comment) => (comment.id === changed.id ? changed : comment)), () => this.fill(note.thread, changed));
  }

  private async remove(note: Note): Promise<void> {
    const review = this.reviews.get(key(note.thread.uri.fsPath));
    if (!review) return;
    const { t } = this.session;
    const confirm = t('review.deleteComment');
    if ((await vscode.window.showWarningMessage(`${confirm}?`, { modal: true, detail: note.saved.comment.slice(0, 200) }, confirm)) !== confirm) return;
    await this.save(review, review.comments.filter((comment) => comment.id !== note.saved.id), () => {
      note.thread.dispose();
      review.threads = review.threads.filter((thread) => thread !== note.thread);
    });
  }

  private async save(review: OpenReview, comments: ReviewComment[], done: () => void): Promise<void> {
    await this.session.run(async (project) => {
      await project.saveComments(review.id, comments);
      review.comments = comments;
      done();
      this.show();
    });
  }

  dispose(): void {
    this.reviews.forEach((review) => review.threads.forEach((thread) => thread.dispose()));
    this.subscriptions.forEach((item) => item.dispose());
  }
}

/** Windows and macOS do not tell upper and lower case apart. */
function key(path: string): string {
  const absolute = resolve(path);
  return process.platform === 'linux' ? absolute : absolute.toLowerCase();
}
