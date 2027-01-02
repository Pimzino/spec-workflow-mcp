import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test as base } from './vscode';

/** The settings of the folder name another one, which only counts once the folder is trusted. */
const test = base.extend({
  workspace: async ({ workspace }, use) => {
    await mkdir(join(workspace.folder, '..', 'other'));
    await mkdir(join(workspace.folder, '.vscode'));
    await writeFile(join(workspace.folder, '.vscode', 'settings.json'), JSON.stringify({ 'specWorkflow.workflowRoot': '../other' }));
    await use(workspace);
  },
});
test.use({ settings: { 'security.workspace.trust.enabled': true, 'security.workspace.trust.startupPrompt': 'never' } });

test('is off in a folder that is not trusted, says why, and starts with the trust', async ({ editor: { page, view, command }, workspace }, testInfo) => {
  const commands = page.locator('.quick-input-list .monaco-list-row').filter({ hasText: /Spec Workflow: (Choose Project Folder|Use Workspace Folder)/ });
  const search = async () => {
    await page.keyboard.press('F1');
    await page.locator('.quick-input-widget .quick-input-box input').first().fill('>Spec Workflow: ');
  };
  await expect(page.getByRole('button', { name: /Restricted Mode/ }).first()).toBeVisible();
  await search();
  await expect(page.locator('.quick-input-list .monaco-list-row').filter({ hasText: 'No matching commands' })).toBeVisible();
  await expect(commands).toHaveCount(0);
  await page.keyboard.press('Escape');

  await command('Extensions: Show Installed Extensions');
  await page.locator('.extensions-viewlet .monaco-list-row').filter({ hasText: 'Spec Workflow' }).first().click();
  await expect(page.locator('.extension-editor')).toContainText('Trust the folder to use it.');
  await page.screenshot({ path: testInfo.outputPath('not-trusted.png') });

  await command('View: Close All Editors');
  await command('Workspaces: Manage Workspace Trust');
  await page.getByRole('button', { name: 'Trust', exact: true }).first().click();
  await expect(page.getByText('You trust this folder')).toBeVisible();
  await page.getByRole('button', { name: /^Close Modal Editor/ }).click();
  await page.getByRole('tab', { name: 'Spec Workflow' }).first().click();
  await expect(view.locator('code')).toHaveText(join(workspace.folder, '..', 'other'));
  await search();
  await expect(commands).toHaveCount(2);
});
