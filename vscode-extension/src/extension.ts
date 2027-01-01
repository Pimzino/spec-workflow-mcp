import * as vscode from 'vscode';
import { UserError } from '../../src/core/errors';
import { setLog } from './host/console';
import { findNews } from './host/news';
import { ReviewEditor } from './host/editor';
import { askForText, showInfo } from './host/messages';
import { decide } from './host/reviews';
import { Session } from './host/session';
import { Sidebar } from './host/sidebar';
import type { FromWebview, SpecRef } from './shared/protocol';

const SETUP_URL = 'https://github.com/Pimzino/spec-workflow-mcp/blob/main/docs/CLIENTS.md';
const SUPPORT_URL = 'https://buymeacoffee.com/pimzino';

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const log = vscode.window.createOutputChannel('Spec Workflow', { log: true });
  // The code shared with the server writes its messages here
  setLog((level, text) => log[level](text));
  const session = new Session(context.workspaceState, log);
  const { t } = session;
  const editor = new ReviewEditor(session);

  const openFile = (path: string) => vscode.window.showTextDocument(vscode.Uri.file(path));
  const copy = async (text: string) => {
    await vscode.env.clipboard.writeText(text);
    vscode.window.setStatusBarMessage(`$(check) ${t('ui.copied')}`, 3000);
  };

  const archive = (name: string) =>
    session.run(async (project) => {
      const archivedName = await project.archive(name);
      await session.refresh();
      const undo = t('ui.undo');
      const message = t(archivedName === name ? 'specs.archivedOne' : 'specs.archivedAs', { name: archivedName });
      void showInfo(message, undo).then((choice) => (choice === undo ? restore(archivedName) : undefined));
    });
  const restore = (name: string) => 
    // An archived spec can have a number behind its name
    session.own(() => session.run((project) => project.restore(name)), ({ group }) => name === group || name.startsWith(`${group}-`));

  const handle = async (message: Exclude<FromWebview, { type: 'ready' }>): Promise<void> => {
    switch (message.type) {
      case 'select':
        return session.select({ name: message.spec, archived: message.archived });
      case 'open-document':
        return session.run(async (project) => openFile(await project.documentPath({ name: message.spec, archived: message.archived }, message.document)));
      case 'open-steering':
        return session.run(async (project) => openFile(await project.steeringDocumentPath(message.document)));
      case 'open-review':
        return editor.open(message.id);
      case 'decide':
        return decide(session, message.ids, message.decision, editor);
      case 'set-task-status':
        return session.run(async (project) => {
          let reason: string | undefined;
          if (message.status === 'blocked') {
            reason = await askForText({ title: t('tasks.blockTitle', { id: message.task }), prompt: t('tasks.blockHint'), placeHolder: t('tasks.blockReason') });
          }
          // Reads again also after Escape, so the list shows the old status
          await session.own(async () => {
            if (message.status !== 'blocked' || reason !== undefined) await project.setTaskStatus(message.spec, message.task, message.status, reason?.trim());
          });
        });
      case 'decide-discovery':
        return session.run(async (project) => {
          try {
            await session.own(() => project.decideDiscovery(message.spec, message.log, message.discovery, message.decision, message.seen));
          } catch (error) {
            // The list shows what is saved now
            await session.refresh();
            if (!(error instanceof UserError)) throw error;
            throw new UserError(`${t('logs.discoveries.failed')}: ${error.statusCode === 412 ? t('logs.discoveries.changed') : error.message}`);
          }
        });
      case 'copy-task-prompt':
        return session.run(async (project) => {
          const task = (await project.getTasks({ name: message.spec, archived: message.archived })).find(({ id }) => id === message.task);
          if (task) await copy(task.prompt ?? `Please work on task ${task.id} for spec "${message.spec}"`);
        });
      case 'copy-steering-prompt':
        return copy(t('steering.prompt'));
      case 'archive':
        return archive(message.spec);
      case 'restore':
        return restore(message.spec);
      case 'choose-folder': {
        const [folder] = (await vscode.window.showOpenDialog({ canSelectFiles: false, canSelectFolders: true, title: t('folder.choose') })) ?? [];
        return folder && setFolder(folder.fsPath);
      }
      case 'reset-folder':
        return setFolder(undefined);
      case 'open-setup':
        return openSetup();
    }
  };
  const openSetup = async () => void (await vscode.env.openExternal(vscode.Uri.parse(SETUP_URL)));
  const setFolder = async (path: string | undefined) =>
    vscode.workspace.getConfiguration('specWorkflow').update('workflowRoot', path, vscode.ConfigurationTarget.Workspace);

  const sidebar = new Sidebar(context.extensionUri, session, handle);

  const openSpec = () =>
    session.run(async (project) => {
      await session.refresh();
      const { specs } = session.state;
      if (specs.length === 0) return void showInfo(t('specs.none'));
      const items = specs.map((spec) => ({ label: spec.displayName, description: spec.name, ref: { name: spec.name, archived: false } satisfies SpecRef }));
      const choice = await vscode.window.showQuickPick(items, { title: t('nav.specs'), matchOnDescription: true });
      if (!choice) return;
      await session.select(choice.ref);
      await sidebar.show('specs');
      const path = await project.currentDocumentPath(choice.ref);
      if (path) await openFile(path);
    });

  const changeLanguage = async () => {
    const settings = vscode.workspace.getConfiguration('specWorkflow');
    // The list of the settings page, so both offer the same
    const { enum: codes, enumDescriptions } = context.extension.packageJSON.contributes.configuration.properties['specWorkflow.language'] as { enum: string[]; enumDescriptions: string[] };
    const setting = settings.get('language', 'auto');
    const names = new Intl.DisplayNames(session.texts.language, { type: 'language' });
    const items = codes.map((code, i) => ({
      label: enumDescriptions[i]!,
      description: code === setting ? t('prefs.currentLanguage') : code === 'auto' || code === session.texts.language ? undefined : names.of(code),
      code,
    }));
    const choice = await vscode.window.showQuickPick(items, { title: t('prefs.language'), matchOnDescription: true });
    if (!choice) return;
    // A language saved for this workspace wins over the one of the user, so it has to change there
    const inWorkspace = settings.inspect('language')?.workspaceValue !== undefined;
    await settings.update('language', choice.code, inWorkspace ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global);
  };

  context.subscriptions.push(
    log,
    session,
    editor,
    sidebar,
    vscode.commands.registerCommand('spec-workflow.openDashboard', () => sidebar.show()),
    vscode.commands.registerCommand('spec-workflow.refreshData', () => session.refresh()),
    vscode.commands.registerCommand('spec-workflow.openSpec', openSpec),
    vscode.commands.registerCommand('spec-workflow.chooseFolder', () => handle({ type: 'choose-folder' })),
    vscode.commands.registerCommand('spec-workflow.resetFolder', () => handle({ type: 'reset-folder' })),
    vscode.commands.registerCommand('spec-workflow.changeLanguage', changeLanguage),
    vscode.commands.registerCommand('spec-workflow.openSettings', () => vscode.commands.executeCommand('workbench.action.openSettings', `@ext:${context.extension.id}`)),
    vscode.commands.registerCommand('spec-workflow.connect', openSetup),
    vscode.commands.registerCommand('spec-workflow.support', () => vscode.env.openExternal(vscode.Uri.parse(SUPPORT_URL))),
    session.onDidChange(({ before, now }) => {
      if (!before) return;
      const { reviews: added, taskDone } = findNews(before, now);
      const reviews = added.filter((review) => !session.isReturning(review));
      if (taskDone && !session.isOwn) sidebar.play('task-completed');
      const [review] = reviews;
      if (!review) return;
      sidebar.play('approval-pending');
      const open = t(reviews.length === 1 ? 'host.openReview' : 'host.showReviews');
      const message = reviews.length === 1 ? t('host.newReview', { name: review.title }) : t('host.newReviews', { count: reviews.length });
      void showInfo(message, open).then(async (choice) => {
        if (choice !== open) return;
        await sidebar.show('reviews');
        if (reviews.length === 1) await editor.open(review.id);
      });
    }),
  );
  await session.open();
}
