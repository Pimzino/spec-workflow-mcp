import * as vscode from 'vscode';
import type { Decision } from '../shared/protocol';
import { type Selection, select } from '../../../src/dashboard_frontend/src/lib/anchor';
import { type ReviewComment, locate } from './comments';
import { type Draft, type Line, possibleLines } from './drafts';
import { ask, showInfo, showWarning } from './messages';
import { comparable, decide, type Reader } from './reviews';
import type { Session } from './session';
import { fileKey as key } from './unsaved';

class Note implements vscode.Comment {
  /** Always a string: the comment view shows it as it was written. */
  body: string;
  mode = vscode.CommentMode.Preview;
  readonly contextValue = 'saved';
  readonly timestamp?: Date;

  constructor(
    readonly saved: ReviewComment,
    readonly author: vscode.CommentAuthorInformation,
    readonly thread: vscode.CommentThread,
  ) {
    this.body = saved.comment;
    const time = Date.parse(saved.timestamp);
    if (time) this.timestamp = new Date(time);
  }
}

/** Long enough to rule out that a document only flashed up. The dashboard waits as long. */
const SEEN_MS = 800;

/** Commands can be called by anybody. Those for a comment only accept what the comment view hands over. */
function isReply(value: unknown): value is vscode.CommentReply {
  const { thread, text } = (value ?? {}) as Partial<vscode.CommentReply>;
  return typeof text === 'string' && thread?.uri instanceof vscode.Uri;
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
  /** The text of each review that was last on screen, also when it was not saved yet. */
  private readonly seen = new Map<string, string>();
  /** The open comment fields, by the address of their editor. The agent may change the file while somebody types. */
  private readonly drafts = new Map<string, Draft>();
  /** What was selected when the comment field that opens next was asked for. */
  private starting?: Selection;
  private readonly lensesChanged = new vscode.EventEmitter<void>();
  private last?: vscode.TextEditor;
  private timer?: NodeJS.Timeout;
  private updates = 0;
  private readonly subscriptions: vscode.Disposable[];

  constructor(private readonly session: Session) {
    this.translate();
    this.allowComments();
    const command = (id: string, action: (argument: unknown) => unknown) => vscode.commands.registerCommand(`spec-workflow.${id}`, action);
    this.subscriptions = [
      this.controller,
      this.highlight,
      session.onDidChange(() => void this.update()),
      session.onDidChangeLanguage(() => this.translate()),
      this.lensesChanged,
      vscode.languages.registerCodeLensProvider({ scheme: 'file' }, { onDidChangeCodeLenses: this.lensesChanged.event, provideCodeLenses: (document) => this.lenses(document) }),
      vscode.workspace.onDidOpenTextDocument((document) => (document.uri.scheme === 'comment' ? this.noteDraft(document) : void this.update())),
      vscode.workspace.onDidCloseTextDocument((document) => void this.drafts.delete(document.uri.toString())),
      vscode.window.onDidChangeActiveTextEditor(() => this.show()),
      vscode.window.onDidChangeVisibleTextEditors(() => this.show()),
      vscode.workspace.onDidChangeTextDocument(({ document, contentChanges }) => this.follow(document, contentChanges)),
      command('approveFromEditor', (uri) => this.decideHere('approve', uri)),
      command('rejectFromEditor', (uri) => this.decideHere('reject', uri)),
      command('requestRevisionFromEditor', (uri) => this.decideHere('needs-revision', uri)),
      command('showApprovalActions', () => this.chooseAction()),
      command('addCommentToSelection', () => this.startComment()),
      command('saveComment', (reply: unknown) => isReply(reply) && this.add(reply)),
      command('editComment', (note: unknown) => note instanceof Note && this.edit(note)),
      command('cancelEditComment', (note: unknown) => note instanceof Note && this.fill(note.thread, note.saved)),
      command('saveEditedComment', (note: unknown) => note instanceof Note && this.change(note)),
      command('deleteComment', (note: unknown) => note instanceof Note && this.remove(note)),
    ];
  }

  /** Everything here that VS Code keeps showing until it gets another text. */
  private translate(): void {
    const { t } = this.session;
    this.controller.options = { prompt: t('review.addComment'), placeHolder: t('review.commentPlaceholder') };
    this.lensesChanged.fire();
    for (const [path, { comments, threads }] of this.reviews) {
      const document = findOpen(path);
      if (!document) {
        // Closed by now. When it is opened again, its comments are made again.
        threads.forEach((thread) => thread.dispose());
        this.reviews.delete(path);
        continue;
      }
      threads.forEach((thread, i) => {
        this.place(thread, comments[i]!, document);
        // Somebody may be editing the text
        if (thread.comments[0]!.mode === vscode.CommentMode.Preview) this.fill(thread, comments[i]!);
      });
    }
  }

  /** VS Code asks once per file where comments are allowed, and again when the provider is another one. */
  private allowComments(): void {
    this.controller.commentingRangeProvider = {
      provideCommentingRanges: (document) => (this.find(document) ? [new vscode.Range(0, 0, Math.max(0, document.lineCount - 1), 0)] : []),
    };
  }

  /** The decisions, as links above the first line of a document under review. */
  private lenses(document: vscode.TextDocument): vscode.CodeLens[] {
    const review = this.find(document);
    if (!review) return [];
    const { t } = this.session;
    const { length } = review.comments;
    const top = new vscode.Range(0, 0, 0, 0);
    const lens = (title: string, command: string) => new vscode.CodeLens(top, { title, command: `spec-workflow.${command}`, arguments: [document.uri] });
    return [
      lens(t('review.approve'), 'approveFromEditor'),
      lens(`${t('review.requestChanges')}${length ? ` (${length})` : ''}`, 'requestRevisionFromEditor'),
      lens(t('review.reject'), 'rejectFromEditor'),
    ];
  }

  private noteDraft(field: vscode.TextDocument): void {
    const document = this.activeEditor?.document;
    if (document && this.find(document)) this.drafts.set(field.uri.toString(), { path: key(document.uri.fsPath), text: document.getText(), selection: this.starting, edits: [] });
    this.starting = undefined;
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
      const document = findOpen(path);
      if (this.reviews.has(path)) continue;
      // Positions need the text. Until the document is open, only the review itself is known.
      if (document) this.reviews.set(path, { ...review, threads: review.comments.map((comment) => this.createThread(document, comment)) });
    }
    if ([...this.reviews.keys()].join('\n') !== known) this.allowComments();
    this.lensesChanged.fire();
    this.show();
  }

  private createThread(document: vscode.TextDocument, comment: ReviewComment): vscode.CommentThread {
    const thread = this.controller.createCommentThread(document.uri, rangeOf(document, comment), []);
    thread.collapsibleState = vscode.CommentThreadCollapsibleState.Collapsed;
    this.place(thread, comment, document);
    this.fill(thread, comment);
    return thread;
  }

  private fill(thread: vscode.CommentThread, comment: ReviewComment): void {
    thread.comments = [new Note(comment, { name: this.session.t('host.comment') }, thread)];
    thread.canReply = false;
  }

  private place(thread: vscode.CommentThread, comment: ReviewComment, document: vscode.TextDocument): void {
    const { t } = this.session;
    const range = rangeOf(document, comment);
    thread.range = range;
    if (comment.selectedText && !isPresent(document, comment)) thread.label = t('review.textChanged');
    else thread.label = comment.selectedText || comment.lineNumber ? t('host.line', { line: range.start.line + 1 }) : t('review.addGeneral');
  }

  /** Moves the comments along when the text around them changes. */
  private follow(document: vscode.TextDocument, changes: readonly vscode.TextDocumentContentChangeEvent[]): void {
    const review = this.find(document);
    if (!review) return;
    // The changes of one event all refer to the text before it. From the bottom up, none moves another.
    const edits = changes.map(({ rangeOffset, rangeLength, text }) => ({ offset: rangeOffset, removed: rangeLength, added: text.length })).sort((a, b) => b.offset - a.offset);
    for (const draft of this.drafts.values()) if (draft.path === key(document.uri.fsPath)) draft.edits.push(...edits);
    review.threads.forEach((thread, i) => {
      const comment = review.comments[i];
      if (!comment) return;
      // Not its text: somebody may be editing that
      this.place(thread, comment, document);
    });
    this.show();
  }

  /** Remembers what is on screen, once it has been there for a moment. */
  private noteSeen(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      for (const { document } of vscode.window.visibleTextEditors) {
        const review = this.find(document);
        if (review) this.seen.set(review.id, comparable(document.getText()));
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

  /** A click above the text names its document. Everything else is about the one in use. */
  private async decideHere(decision: Decision, uri?: unknown): Promise<void> {
    const named = uri instanceof vscode.Uri && uri.scheme === 'file' ? this.reviews.get(key(uri.fsPath)) : undefined;
    const review = named ?? this.active;
    if (review) await decide(this.session, [review.id], decision, this);
    // The second half of a double click comes after the decision
    else if (!uri) this.explain();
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
        { label: `$(request-changes) ${t('review.requestChanges')}`, run: () => this.decideHere('needs-revision') },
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
    this.starting = select(document.getText(), { start: document.offsetAt(range.start), end: document.offsetAt(range.end) });
    await vscode.commands.executeCommand('workbench.action.addComment');
  }

  private async add({ thread, text }: vscode.CommentReply): Promise<void> {
    const document = await vscode.workspace.openTextDocument(thread.uri);
    const review = this.find(document);
    if (!review || !text.trim()) return;
    let range = thread.range ?? new vscode.Range(0, 0, 0, 0);
    // The plus sign next to a line number stands for the whole line
    if (range.isEmpty) range = document.lineAt(range.start.line).range;
    const path = key(document.uri.fsPath);
    // The field is still the active editor when its button is pressed
    const draft = this.drafts.get(vscode.window.activeTextEditor?.document.uri.toString() ?? '') ?? [...this.drafts.values()].findLast((open) => open.path === path);
    const place = { start: document.offsetAt(range.start), end: document.offsetAt(range.end) };
    let selection = draft?.selection;
    if (draft && !selection && draft.edits.length > 0) {
      const line = await this.chooseLine(draft.text, possibleLines(draft, place.start, place.end));
      // VS Code has emptied the field by now. Without a line the comment is about the whole document, so its text is not lost.
      selection = select(draft.text, line ?? { start: 0, end: 0 });
    }
    selection ??= select(document.getText(), place);
    const comment: ReviewComment = {
      id: `comment_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
      type: 'general',
      comment: text.trim(),
      timestamp: new Date().toISOString(),
    };
    if (selection.selectedText.trim()) {
      Object.assign(comment, { type: 'selection', ...selection });
      const now = locate(comment, document.getText());
      if (now) Object.assign(comment, { startOffset: now.start, endOffset: now.end });
      const lines = (now || !draft ? document.getText() : draft.text).slice(0, comment.startOffset);
      comment.lineNumber = lines.split('\n').length;
    }
    await this.save(review, (current) => [...current, comment], () => {
      this.place(thread, comment, document);
      this.fill(thread, comment);
      review.threads.push(thread);
      if (comment.selectedText && !isPresent(document, comment)) void showWarning(this.session.t('host.textGone'));
    });
  }

  /** After a larger change only the person who writes knows which line it was. */
  private async chooseLine(text: string, lines: Line[]): Promise<Line | undefined> {
    if (lines.length < 2) return lines[0];
    const { t } = this.session;
    const items: (vscode.QuickPickItem & { line?: Line })[] = [
      ...lines.map((line) => ({ label: t('host.line', { line: line.number }), description: text.slice(line.start, line.end).trim(), line })),
      { label: t('review.addGeneral') },
    ];
    return (await vscode.window.showQuickPick(items, { title: t('review.addComment'), placeHolder: t('host.whichLine'), matchOnDescription: true, ignoreFocusOut: true }))?.line;
  }

  private edit(note: Note): void {
    note.mode = vscode.CommentMode.Editing;
    note.thread.comments = [note];
  }

  private async change(note: Note): Promise<void> {
    const review = this.reviews.get(key(note.thread.uri.fsPath));
    const text = note.body.trim();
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

const findOpen = (path: string) => vscode.workspace.textDocuments.find(({ uri }) => uri.scheme === 'file' && key(uri.fsPath) === path);

/** Whether the text that somebody commented on is still there. */
const isPresent = (document: vscode.TextDocument, comment: ReviewComment) => locate({ ...comment, lineNumber: undefined }, document.getText()) !== null;

function rangeOf(document: vscode.TextDocument, comment: ReviewComment): vscode.Range {
  const place = locate(comment, document.getText());
  return place ? new vscode.Range(document.positionAt(place.start), document.positionAt(place.end)) : new vscode.Range(0, 0, 0, 0);
}
