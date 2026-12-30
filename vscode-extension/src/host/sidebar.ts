import { randomBytes } from 'crypto';
import * as vscode from 'vscode';
import { type FromWebview, type Sound, type Tab, type ToWebview, parseMessage } from '../shared/protocol';
import { textsFor } from './i18n';
import type { Session } from './session';

/** The view in the side bar. It shows the state and sends back what a person clicks. */
export class Sidebar implements vscode.WebviewViewProvider, vscode.Disposable {
  private view?: vscode.WebviewView;
  private ready = false;
  private nextTab?: Tab;
  private readonly subscriptions: vscode.Disposable[];

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly session: Session,
    private readonly handle: (message: Exclude<FromWebview, { type: 'ready' }>) => Promise<void>,
  ) {
    this.subscriptions = [
      vscode.window.registerWebviewViewProvider('spec-workflow.sidebar', this, { webviewOptions: { retainContextWhenHidden: true } }),
      session.onDidChange(() => this.sendState()),
      session.onDidChangeLanguage(() => {
        this.sendLanguage();
        this.sendState();
      }),
    ];
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    this.ready = false;
    view.webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview')] };
    view.webview.onDidReceiveMessage(async (value: unknown) => {
      const message = parseMessage(value);
      if (message?.type !== 'ready') return message && this.handle(message);
      this.ready = true;
      this.sendLanguage();
      this.sendState();
      if (this.nextTab) this.send({ type: 'show', tab: this.nextTab });
      this.nextTab = undefined;
    });
    view.onDidDispose(() => {
      this.view = undefined;
      this.ready = false;
    });
    view.webview.html = this.html(view.webview);
    this.showCount();
  }

  async show(tab?: Tab): Promise<void> {
    if (this.ready && tab) this.send({ type: 'show', tab });
    else this.nextTab = tab;
    await vscode.commands.executeCommand('spec-workflow.sidebar.focus');
  }

  play(sound: Sound): void {
    const settings = vscode.workspace.getConfiguration('specWorkflow.notifications.sounds');
    const wanted = settings.get(sound === 'approval-pending' ? 'approvalSound' : 'taskCompletionSound', true);
    if (wanted && settings.get('enabled', true)) this.send({ type: 'play', sound, volume: Math.min(1, Math.max(0, settings.get('volume', 0.5))) });
  }

  private send(message: ToWebview): void {
    if (this.ready) void this.view?.webview.postMessage(message);
  }

  private sendLanguage(): void {
    this.send(textsFor(this.session.texts.language));
  }

  private sendState(): void {
    this.send({ type: 'state', state: this.session.state });
    this.showCount();
  }

  private showCount(): void {
    const { length } = this.session.state.reviews;
    if (this.view) this.view.badge = length ? { value: length, tooltip: `${this.session.t('overview.pending')}: ${length}` } : undefined;
  }

  private html(webview: vscode.Webview): string {
    const nonce = randomBytes(16).toString('base64url');
    const uri = (...path: string[]) => webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview', ...path)).toString();
    const policy = [`default-src 'none'`, `script-src 'nonce-${nonce}'`, ...['style', 'font', 'media'].map((kind) => `${kind}-src ${webview.cspSource}`)].join('; ');
    return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${uri('main.css')}">
<title>Spec Workflow</title>
</head>
<body>
<div id="root" data-sounds="${uri('sounds')}"></div>
<script nonce="${nonce}" src="${uri('main.js')}"></script>
</body>
</html>`;
  }

  dispose(): void {
    this.subscriptions.forEach((item) => item.dispose());
  }
}
