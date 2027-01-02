import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, test as base, expect, type ElectronApplication, type FrameLocator, type Page } from '@playwright/test';
import { downloadAndUnzipVSCode, resolveCliArgsFromVSCodeExecutablePath } from '@vscode/test-electron';
import { Workspace } from './seed';

export { expect };

/** Quiet, the same on every computer, and with dialogs that a test can click. */
const SETTINGS = {
  'workbench.secondarySideBar.defaultVisibility': 'hidden',
  'workbench.startupEditor': 'none',
  'window.dialogStyle': 'custom',
  'files.simpleDialog.enable': true,
  'telemetry.telemetryLevel': 'off',
  'update.mode': 'none',
  'extensions.autoCheckUpdates': false,
  'extensions.ignoreRecommendations': true,
  'chat.disableAIFeatures': true,
  'workbench.hover.delay': 5000,
  'security.workspace.trust.enabled': false,
};

export interface Editor {
  app: ElectronApplication;
  page: Page;
  /** The page inside the view of the extension. */
  view: FrameLocator;
  command(title: string): Promise<void>;
  problems: string[];
  /** What the extension wrote to its log. */
  log(): Promise<string>;
  /** Changes settings while VS Code runs. */
  configure(settings: Record<string, unknown>): Promise<void>;
}

interface Options {
  settings: Record<string, unknown>;
}

export const test = base.extend<Options & { workspace: Workspace; editor: Editor }, { installed: { executable: string; extensions: string } }>({
  settings: [{}, { option: true }],
  installed: [
    async ({}, use) => {
      const vsix = process.env.VSIX;
      if (!vsix || !existsSync(vsix)) throw new Error('Set VSIX to the packed extension. The README says how to pack it.');
      const executable = await downloadAndUnzipVSCode({ version: process.env.VSCODE_VERSION ?? 'stable', cachePath: process.env.VSCODE_CACHE ?? join(tmpdir(), 'vscode-test') });
      const root = await mkdtemp(join(tmpdir(), 'swm-vscode-'));
      const extensions = join(root, 'extensions');
      const [cli, ...args] = resolveCliArgsFromVSCodeExecutablePath(executable, { reuseMachineInstall: true });
      const result = spawnSync(cli!, [...args, '--extensions-dir', extensions, '--user-data-dir', join(root, 'user'), '--install-extension', vsix], { encoding: 'utf8', shell: process.platform === 'win32' });
      if (result.status !== 0) throw new Error(`Could not install ${vsix}:\n${result.stdout}${result.stderr}`);
      await use({ executable, extensions });
      await rm(root, { recursive: true, force: true, maxRetries: 5 });
    },
    { scope: 'worker', timeout: 300_000 },
  ],
  workspace: async ({ settings }, use) => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'swm-ws-')));
    const workspace = new Workspace(join(root, 'shop'));
    // With another folder in the settings, the workspace folder itself stays empty
    const elsewhere = 'specWorkflow.workflowRoot' in settings;
    await mkdir(workspace.folder);
    await (elsewhere ? new Workspace(join(root, 'other')) : workspace).seed();
    await use(workspace);
    await rm(root, { recursive: true, force: true, maxRetries: 5 });
  },
  editor: async ({ installed, workspace, settings }, use) => {
    const root = await mkdtemp(join(tmpdir(), 'swm-user-'));
    await mkdir(join(root, 'user', 'User'), { recursive: true });
    const configure = (more: Record<string, unknown>) => writeFile(join(root, 'user', 'User', 'settings.json'), JSON.stringify({ ...SETTINGS, ...settings, ...more }));
    await configure({});
    const log = async () => {
      const files = await readdir(join(root, 'user', 'logs'), { recursive: true });
      return (await Promise.all(files.filter((file) => file.endsWith('Spec Workflow.log')).map((file) => readFile(join(root, 'user', 'logs', file), 'utf8')))).join('');
    };
    // A test may change the list of extensions
    await cp(installed.extensions, join(root, 'extensions'), { recursive: true });
    const { ELECTRON_RUN_AS_NODE: runAsNode, ...env } = process.env;
    void runAsNode;
    const app = await _electron.launch({
      executablePath: installed.executable,
      args: ['--no-sandbox', '--disable-gpu', '--skip-welcome', '--skip-release-notes', '--disable-updates', `--user-data-dir=${join(root, 'user')}`, `--extensions-dir=${join(root, 'extensions')}`, workspace.folder],
      // As started in a terminal. Otherwise VS Code runs the login shell of the person, and shows a message when that is slow.
      env: { ...env, VSCODE_CLI: '1' } as Record<string, string>,
    });
    const page = await app.firstWindow();
    const problems: string[] = [];
    page.on('console', (message) => {
      if (/Content Security Policy|spec-workflow.*(?:error|failed)/i.test(message.text()) && !/vscode-file:\/\/vscode-app\/.*(?:sandbox|img)/.test(message.text())) problems.push(message.text());
    });
    page.on('pageerror', (error) => problems.push(error.message));
    await page.locator('.monaco-workbench').waitFor();
    const view = page.frameLocator('iframe.webview.ready').frameLocator('#active-frame');
    const command = async (title: string) => {
      await page.keyboard.press('F1');
      const input = page.locator('.quick-input-widget .quick-input-box input').first();
      await input.fill(`>${title}`);
      await page.locator('.quick-input-list .monaco-list-row').filter({ hasText: title }).first().click();
    };
    await page.getByRole('tab', { name: 'Spec Workflow' }).first().click();
    // Away from the icon, whose tooltip would cover the view
    await page.mouse.move(900, 700);
    await view.getByRole('tab').first().waitFor();
    await use({ app, page, view, command, problems, log, configure });
    await app.close();
    await rm(root, { recursive: true, force: true, maxRetries: 5 });
  },
});
