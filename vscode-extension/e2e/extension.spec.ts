import { createHash } from 'node:crypto';
import { chmod, cp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import type { Page } from '@playwright/test';
import { Workspace } from './seed';
import { type Editor, expect, test } from './vscode';

/** The key for the end of a document. */
const END = process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End';

const question = (page: Page) => page.locator('.quick-input-widget .quick-input-box input').first();
/** VS Code has messages of its own, so a test always names the one it means. */
const message = (page: Page, text: string) => page.locator('.notification-list-item').filter({ hasText: text });
/** VS Code shows three at most. */
async function closeMessage(page: Page, text: string): Promise<void> {
  // The button only shows under the mouse, and a real one can move away at any time
  await message(page, text).locator('.codicon-notifications-clear').dispatchEvent('click');
  await expect(message(page, text)).toHaveCount(0);
}
/** A text of the extension or the dashboard, as people with this language see it. */
async function textOf(language: string, key: string, values: Record<string, string> = {}): Promise<string> {
  const files = await Promise.all(['../src/locales', '../../src/dashboard_frontend/src/locales'].map((folder) => readFile(join(__dirname, folder, `${language}.json`), 'utf8')));
  const find = (file: string) => key.split('.').reduce<unknown>((value, part) => (value as Record<string, unknown> | undefined)?.[part], JSON.parse(file));
  return (files.map(find).find(Boolean) as string).replace(/{{(\w+)}}/g, (_, name: string) => values[name]!);
}

/** The links above the first line push the text down, and a click before that is on the wrong line. */
async function openThread(page: Page) {
  await expect(page.locator('.codelens-decoration')).toBeVisible();
  await page.locator('.comment-range-glyph.comment-thread').first().click();
}

test('opens every view and shows what is in the project', async ({ editor: { view, problems } }) => {
  await expect(view.getByRole('button', { name: /Pending reviews 3/ })).toBeVisible();
  await expect(view.getByRole('button', { name: /Tasks done 1 of 4/ })).toBeVisible();
  await view.getByRole('tab', { name: 'Reviews: 3' }).click();
  await expect(view.getByRole('listitem')).toHaveCount(3);
  await expect(view.getByRole('listitem').first()).toContainText('Steering: product direction');
  await view.getByRole('tab', { name: 'Specs' }).click();
  await view.getByRole('button', { name: /Checkout redesign/ }).click();
  await expect(view.getByRole('button', { name: /Requirements/ })).toBeEnabled();
  await view.getByRole('button', { name: /^Archived/ }).click();
  await expect(view.getByRole('button', { name: /Old login/ })).toBeVisible();
  await view.getByRole('tab', { name: 'Tasks' }).click();
  await view.getByRole('combobox', { name: 'Spec' }).selectOption({ label: 'Checkout redesign' });
  await expect(view.getByText('1 of 4 done')).toBeVisible();
  await view.getByRole('button', { name: /Build the payment form/ }).click();
  await expect(view.getByText('src/checkout/form.tsx')).toBeVisible();
  await view.getByRole('tab', { name: 'Logs' }).click();
  await view.getByRole('button', { name: /Added the payment table/ }).click();
  await expect(view.getByText('POST /api/payments')).toBeVisible();
  await view.getByRole('tab', { name: 'Steering' }).click();
  await expect(view.getByRole('button', { name: /Structure/ })).toBeDisabled();
  await view.getByRole('button', { name: /Technology/ }).click();
  expect(problems).toEqual([]);
});

test('changes the language from the Command Palette', async ({ editor: { page, view, command }, workspace }) => {
  const input = page.locator('.quick-input-widget .quick-input-box input').first();
  const lines = page.locator('.quick-input-list .monaco-list-row');
  await command('Spec Workflow: Change Language');
  await expect(page.locator('.quick-input-title')).toHaveText('Language');
  await expect(lines).toHaveCount(12);
  await expect(lines.filter({ hasText: 'Current' })).toHaveText(/Same language as the editor/);
  await input.fill('german');
  await expect(lines).toHaveCount(1);
  await expect(lines).toContainText('Deutsch');
  await input.press('Enter');
  await expect(view.locator('html')).toHaveAttribute('lang', 'de');

  // A language saved for the workspace wins, so the command changes that one
  const file = join(workspace.folder, '.vscode', 'settings.json');
  await mkdir(join(workspace.folder, '.vscode'));
  await writeFile(file, '{ "specWorkflow.language": "fr" }');
  await expect(view.locator('html')).toHaveAttribute('lang', 'fr');
  await command('Spec Workflow: Change Language');
  await input.fill('العربية');
  await expect(lines).toHaveCount(1);
  await input.press('Enter');
  await expect(view.locator('html')).toHaveAttribute('dir', 'rtl');
  expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ 'specWorkflow.language': 'ar' });
});

test('chooses another project folder from the Command Palette and goes back', async ({ editor: { page, view, command }, workspace }, testInfo) => {
  const other = new Workspace(join(workspace.folder, '..', 'other'));
  await other.write('specs/loyalty/design.md', '# Design\n');
  const input = page.locator('.quick-input-widget .quick-input-box input').first();
  const lines = page.locator('.quick-input-list .monaco-list-row');
  // There is nothing to go back from
  await page.keyboard.press('F1');
  await input.fill('>Spec Workflow: ');
  await expect(lines.filter({ hasText: 'Choose Project Folder' })).toBeVisible();
  await expect(lines.filter({ hasText: 'Use Workspace Folder' })).toHaveCount(0);
  await page.keyboard.press('Escape');

  await command('Spec Workflow: Choose Project Folder');
  await expect(page.locator('.quick-input-title')).toHaveText('Choose folder');
  await input.fill(other.folder);
  await page.locator('.quick-input-widget').getByRole('button', { name: 'OK' }).click();
  await expect(view.locator('code')).toHaveText(other.folder);
  await page.screenshot({ path: testInfo.outputPath('chosen.png') });

  await command('Spec Workflow: Use Workspace Folder');
  await expect(view.locator('code')).toHaveText(workspace.folder);
  await expect(view.getByRole('button', { name: /Pending reviews 3/ })).toBeVisible();
});

test('approves a review in the side bar and takes it back', async ({ editor: { page, view }, workspace }) => {
  await view.getByRole('tab', { name: 'Reviews: 3' }).click();
  await view.getByRole('button', { name: 'Approve: Order tracking: requirements' }).click();
  // Nobody has read it here, so it asks
  const dialog = page.locator('.monaco-dialog-box');
  await expect(dialog).toContainText('You have not opened the current version here');
  await expect(dialog.getByRole('button', { name: 'Open review' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Approve anyway' }).click();
  await expect(view.getByRole('tab', { name: 'Reviews: 2' })).toBeVisible();
  expect(await workspace.stored('order-tracking', 'approval_1_order')).toMatchObject({ status: 'approved', response: 'Approved in VS Code' });
  const message = page.locator('.notification-list-item').filter({ hasText: 'Approved: Order tracking: requirements' });
  await message.getByRole('button', { name: 'Undo' }).click();
  await expect(view.getByRole('tab', { name: 'Reviews: 3' })).toBeVisible();
  expect(await workspace.stored('order-tracking', 'approval_1_order')).toMatchObject({ status: 'pending' });
  // Taking it back is no news, but a new request is
  await page.waitForTimeout(1500);
  await expect(page.locator('.notification-list-item').filter({ hasText: 'Review requested' })).toHaveCount(0);
  await workspace.review('approval_4_new', 'checkout-redesign', 'specs/checkout-redesign/design.md', 'Checkout redesign: design', 0);
  await expect(page.locator('.notification-list-item').filter({ hasText: 'Review requested: Checkout redesign: design' })).toBeVisible();
});

test('a double click approves one review, and an open one without a question', async ({ editor: { page, view }, workspace }) => {
  await view.getByRole('tab', { name: 'Reviews: 3' }).click();
  await view.getByRole('button', { name: /^Steering: product direction/ }).click();
  await expect(page.getByRole('tab', { name: /product\.md/ })).toBeVisible();
  await page.waitForTimeout(1500);
  await view.getByRole('button', { name: 'Approve: Steering: product direction' }).dblclick();
  await expect(view.getByRole('tab', { name: 'Reviews: 2' })).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(page.locator('.monaco-dialog-box')).toHaveCount(0);
  expect((await workspace.stored('steering', 'approval_3_product')).status).toBe('approved');
  expect((await workspace.stored('gift-cards', 'approval_2_gift')).status).toBe('pending');
});

test('does not decide about a text that changed while it asked', async ({ editor: { page, view }, workspace }) => {
  await view.getByRole('tab', { name: 'Reviews: 3' }).click();
  await view.getByRole('button', { name: 'Reject: Gift cards: design' }).click();
  const input = page.locator('.quick-input-widget .quick-input-box input').first();
  await input.fill('Too simple');
  await workspace.write('specs/gift-cards/design.md', '# Another design\n');
  await input.press('Enter');
  await expect(message(page, 'The document has changed')).toBeVisible();
  expect((await workspace.stored('gift-cards', 'approval_2_gift')).status).toBe('pending');
});

test('does not replace a decision that somebody made while it asked', async ({ editor: { page, view }, workspace }) => {
  await view.getByRole('tab', { name: 'Reviews: 3' }).click();
  await view.getByRole('button', { name: 'Reject: Gift cards: design' }).click();
  const input = page.locator('.quick-input-widget .quick-input-box input').first();
  await input.fill('Too simple');
  // As the dashboard or another window writes it
  await workspace.review('approval_2_gift', 'gift-cards', 'specs/gift-cards/design.md', 'Gift cards: design', 9, { status: 'approved', response: 'Approved via dashboard', respondedAt: new Date().toISOString() });
  const before = await workspace.stored('gift-cards', 'approval_2_gift');
  await input.press('Enter');
  await expect(message(page, 'This review already has a decision')).toBeVisible();
  await expect(view.getByRole('tab', { name: 'Reviews: 2' })).toBeVisible();
  expect(await workspace.stored('gift-cards', 'approval_2_gift')).toEqual(before);
});

test.describe('the reason of a rejection', () => {
  const reject = ({ view }: Editor) => view.getByRole('button', { name: 'Reject: Gift cards: design' }).click();
  const stored = (workspace: Workspace) => workspace.stored('gift-cards', 'approval_2_gift');

  test('is back after an undo, and the newest one stays', async ({ editor, workspace }, testInfo) => {
    const { page, view } = editor;
    const input = question(page);
    await view.getByRole('tab', { name: 'Reviews: 3' }).click();
    await reject(editor);
    await input.fill('Too simple');
    await input.press('Enter');
    await expect(view.getByRole('tab', { name: 'Reviews: 2' })).toBeVisible();
    await message(page, 'Rejected: Gift cards: design').getByRole('button', { name: 'Undo' }).click();
    await expect(view.getByRole('tab', { name: 'Reviews: 3' })).toBeVisible();
    await reject(editor);
    await expect(input).toHaveValue('Too simple');
    await page.screenshot({ path: testInfo.outputPath('reason.png') });

    // Written on, and closed without sending it
    await page.keyboard.type(' for us');
    await page.keyboard.press('Escape');
    await expect(input).toBeHidden();
    await reject(editor);
    await expect(input).toHaveValue('Too simple for us');
    await input.press('Enter');
    await expect.poll(() => stored(workspace)).toMatchObject({ status: 'rejected', response: 'Too simple for us' });
    await expect(view.getByRole('tab', { name: 'Reviews: 2' })).toBeVisible();

    // The dashboard was faster with the undo, and there is a new reason by now
    await workspace.review('approval_2_gift', 'gift-cards', 'specs/gift-cards/design.md', 'Gift cards: design', 9);
    await expect(view.getByRole('tab', { name: 'Reviews: 3' })).toBeVisible();
    await reject(editor);
    await expect(input).toHaveValue('');
    await input.fill('Not needed any more');
    await page.keyboard.press('Escape');
    await message(page, 'Rejected: Gift cards: design').getByRole('button', { name: 'Undo' }).click();
    await expect(message(page, 'This review has changed since then.')).toBeVisible();
    await reject(editor);
    await expect(input).toHaveValue('Not needed any more');
  });

  test('is back for each of several reviews, and does not replace the one of a single review', async ({ editor, workspace }) => {
    const { page, view } = editor;
    const input = question(page);
    const rejectBoth = async () => {
      await view.getByRole('button', { name: 'Select' }).click();
      await view.getByRole('checkbox', { name: 'Select Gift cards: design' }).check();
      await view.getByRole('checkbox', { name: 'Select Order tracking: requirements' }).check();
      await view.getByRole('button', { name: 'Reject', exact: true }).click();
    };
    await view.getByRole('tab', { name: 'Reviews: 3' }).click();
    await rejectBoth();
    await input.fill('The scope changed');
    await input.press('Enter');
    await message(page, 'Rejected: Documents: 2').getByRole('button', { name: 'Undo' }).click();
    await expect(view.getByRole('tab', { name: 'Reviews: 3' })).toBeVisible();
    await view.getByRole('button', { name: 'Cancel' }).click();
    await reject(editor);
    await expect(input).toHaveValue('The scope changed');
    await input.fill('Only about gift cards');
    await page.keyboard.press('Escape');

    await rejectBoth();
    await expect(input).toHaveValue('');
    await input.fill('About both');
    await page.keyboard.press('Escape');
    await view.getByRole('button', { name: 'Cancel' }).click();
    await reject(editor);
    await expect(input).toHaveValue('Only about gift cards');
    await page.keyboard.press('Escape');

    await rejectBoth();
    await input.fill('About both');
    await input.press('Enter');
    await message(page, 'Rejected: Documents: 2').getByRole('button', { name: 'Undo' }).click();
    await expect(view.getByRole('tab', { name: 'Reviews: 3' })).toBeVisible();
    await view.getByRole('button', { name: 'Cancel' }).click();
    await reject(editor);
    await expect(input).toHaveValue('Only about gift cards');
    await page.keyboard.press('Escape');
    await view.getByRole('button', { name: 'Reject: Order tracking: requirements' }).click();
    await expect(input).toHaveValue('The scope changed');
    expect((await stored(workspace)).status).toBe('pending');
  });

  test('is still there when the window starts again, and not in a copy of the project', async ({ editor, workspace }) => {
    const { page, view, command, configure } = editor;
    await view.getByRole('tab', { name: 'Reviews: 3' }).click();
    await reject(editor);
    await question(page).fill('Too simple');
    await page.keyboard.press('Escape');
    const restarted = page.waitForEvent('domcontentloaded');
    await command('Developer: Reload Window');
    await restarted;
    await view.getByRole('tab', { name: 'Reviews: 3' }).click();
    await reject(editor);
    await expect(question(page)).toHaveValue('Too simple');
    await page.keyboard.press('Escape');

    // The reviews in it have the same names
    await cp(workspace.folder, join(workspace.folder, '..', 'copy'), { recursive: true });
    await configure({ 'specWorkflow.workflowRoot': '../copy' });
    await expect(view.locator('.elsewhere')).toContainText(/[\\/]copy$/);
    await reject(editor);
    await expect(question(page)).toHaveValue('');
  });
});

test('brings the note of a change request back as a comment', async ({ editor: { page, view }, workspace }) => {
  await view.getByRole('tab', { name: 'Reviews: 3' }).click();
  await view.getByRole('button', { name: /^Gift cards: design/ }).click();
  const links = page.locator('.codelens-decoration');
  await links.locator('a', { hasText: 'Request changes' }).click();
  await question(page).fill('Codes must expire');
  await question(page).press('Enter');
  await message(page, 'Changes requested: Gift cards: design').getByRole('button', { name: 'Undo' }).click();
  await expect(links).toContainText('Request changes (1)');
  expect(await workspace.stored('gift-cards', 'approval_2_gift')).toMatchObject({ status: 'pending', comments: [{ type: 'general', comment: 'Codes must expire' }] });
});

test('says in every language that a review has a decision', async ({ editor: { page, view, configure }, workspace }, testInfo) => {
  test.setTimeout(180_000);
  const input = question(page);
  const review = (more = {}) => workspace.review('approval_2_gift', 'gift-cards', 'specs/gift-cards/design.md', 'Gift cards: design', 9, more);
  const seen: string[] = [];
  await view.getByRole('tab', { name: 'Reviews: 3' }).click();
  for (const language of ['ar', 'de', 'en', 'es', 'fr', 'it', 'ja', 'ko', 'pt', 'ru', 'zh']) {
    await configure({ 'specWorkflow.language': language });
    await expect(view.locator('html')).toHaveAttribute('lang', language);
    await expect(view.getByRole('listitem')).toHaveCount(3);
    await view.getByRole('listitem').filter({ hasText: 'Gift cards: design' }).getByRole('button').last().click();
    await input.fill('Too simple');
    await review({ status: 'approved', respondedAt: new Date().toISOString() });
    await input.press('Enter');
    const decided = await textOf(language, 'host.decided');
    await expect(message(page, decided)).toBeVisible();
    seen.push(decided);
    await review();
    // The message that there is a review again
    await closeMessage(page, await textOf(language, 'host.newReview', { name: 'Gift cards: design' }));
    await closeMessage(page, decided);
  }
  expect(new Set(seen).size).toBe(11);
  await writeFile(testInfo.outputPath('messages.json'), JSON.stringify(seen, null, 2));
});

test.describe('in another language', () => {
  test.use({ settings: { 'specWorkflow.language': 'de' } });
  const says = async ({ page }: Editor, key: string, values?: Record<string, string>) => {
    const text = await textOf('de', key, values);
    await expect(message(page, text)).toBeVisible();
    await closeMessage(page, text);
    // After three messages in 800 ms, VS Code only puts more of them in its list. A person is never that fast.
    await page.waitForTimeout(800);
  };

  test.describe('when VS Code does not report changes of files', () => {
    test.use({ settings: { 'specWorkflow.language': 'de', 'files.watcherExclude': { '**/.spec-workflow/**': true } } });
    test('says why a spec cannot be opened, archived or restored', async ({ editor, workspace }) => {
      const { view } = editor;
      const open = (name: RegExp) => view.getByRole('button', { name }).click();
      await workspace.write('notes.txt', 'Notes');
      await workspace.write('shared/design.md', '# Design\n');
      await view.getByRole('tab', { name: 'Spezifikationen' }).click();
      await open(/^Gift cards/);
      await rm(workspace.path('specs/gift-cards/design.md'));
      await symlink(workspace.path('notes.txt'), workspace.path('specs/gift-cards/design.md'));
      await open(/^Design/);
      await says(editor, 'host.notMarkdown');
      await rm(workspace.path('specs/gift-cards'), { recursive: true });
      await open(/^Archivieren$/);
      await says(editor, 'spec.notFound');
      await symlink(workspace.path('shared'), workspace.path('specs/gift-cards'), 'junction');
      await open(/^Archivieren$/);
      await says(editor, 'host.specIsLink', { name: 'gift-cards' });

      await workspace.write('specs/old-login/design.md', '# Design\n');
      await open(/^Archiviert/);
      await open(/^Old login/);
      await open(/^Wiederherstellen$/);
      await says(editor, 'host.specExists', { name: 'old-login' });
      await rm(workspace.path('specs'), { recursive: true });
      await mkdir(join(workspace.folder, '..', 'outside'));
      await symlink(join(workspace.folder, '..', 'outside'), workspace.path('specs'), 'junction');
      await open(/^Wiederherstellen$/);
      await says(editor, 'host.noSpecsFolder', { name: 'old-login' });
    });
  });

  test('says why a task was not changed', async ({ editor, workspace }) => {
    const { page, view } = editor;
    const file = 'specs/checkout-redesign/tasks.md';
    const tasks = await workspace.read(file);
    await view.getByRole('tab', { name: 'Aufgaben' }).click();
    await view.getByRole('combobox', { name: 'Spezifikation' }).selectOption({ label: 'Checkout redesign' });
    /** Changes the files while the question for the reason is open. */
    const block = async (meanwhile: () => Promise<unknown>) => {
      await view.getByRole('combobox', { name: /^Status von Aufgabe 4/ }).selectOption('blocked');
      await expect(question(page)).toBeVisible();
      await meanwhile();
      await question(page).press('Enter');
    };
    await block(() => workspace.write(file, tasks.replace('- [ ] 4. Update the help page\n', '')));
    await says(editor, 'host.taskGone', { id: '4' });
    await workspace.write(file, tasks);
    await block(() => rm(workspace.path(file)));
    await says(editor, 'host.fileMissing');
    await workspace.write(file, tasks);
    await block(() => mkdir(workspace.path(`${file}.lock`)));
    await says(editor, 'host.lockFolder', { name: 'tasks.md.lock' });
    expect(await workspace.read(file)).toBe(tasks);
  });

  test('says why a review cannot be opened or changed', async ({ editor, workspace }) => {
    test.skip(process.platform === 'win32', 'files cannot be made unreadable that way');
    const { page, view } = editor;
    await writeFile(join(workspace.folder, '.env'), 'TOKEN=x');
    await workspace.review('approval_9_env', 'gift-cards', '', 'Settings', 1, { filePath: '.env' });
    await workspace.review('approval_8_gone', 'gift-cards', 'specs/gift-cards/gone.md', 'Gone', 1);
    await view.getByRole('tab', { name: 'Reviews: 5' }).click();
    await view.getByRole('button', { name: /^Settings/ }).click();
    await says(editor, 'review.refused');
    await view.getByRole('button', { name: /^Gone/ }).click();
    await says(editor, 'host.notInProject', { path: '.spec-workflow/specs/gift-cards/gone.md' });
    await chmod(workspace.path('specs/order-tracking/requirements.md'), 0o000);
    await view.getByRole('button', { name: /^Order tracking/ }).click();
    await says(editor, 'review.unreadable');

    await view.getByRole('button', { name: /^Ablehnen: Gone/ }).click();
    await question(page).fill('x');
    await rm(workspace.path('approvals/gift-cards/approval_8_gone.json'));
    await question(page).press('Enter');
    await says(editor, 'review.notFound');

    await view.getByRole('button', { name: /^Ablehnen: Settings/ }).click();
    await question(page).fill('x');
    await question(page).press('Enter');
    const undo = message(page, 'Abgelehnt: Settings').getByRole('button', { name: await textOf('de', 'ui.undo') });
    await expect(undo).toBeVisible();
    await workspace.review('approval_9_env', 'gift-cards', '', 'Settings', 1, { filePath: '.env' });
    await undo.click();
    await says(editor, 'host.reviewChanged');

    await view.getByRole('button', { name: /^Ablehnen: Settings/ }).click();
    await question(page).fill('x');
    await question(page).press('Enter');
    await expect(undo).toBeVisible();
    await workspace.review('approval_9_env', 'gift-cards', '', 'Settings', 1, { filePath: '.env', status: 'approved', respondedAt: '2027-01-01T00:00:00Z' });
    await undo.click();
    await says(editor, 'host.reviewChanged');
  });

  test('says when a discovery is gone', async ({ editor, workspace }) => {
    const { view } = editor;
    const file = 'specs/checkout-redesign/Implementation Logs/task-2_20260102_abd.md';
    await workspace.discoveries(file, 'abd-2', 'Built the payment form');
    await view.getByRole('tab', { name: /^Protokolle/ }).click();
    await view.getByRole('combobox', { name: 'Spezifikation' }).selectOption('checkout-redesign');
    await view.getByRole('button', { name: /^Built the payment form/ }).click();
    // The dashboard is writing the file at this moment, so the extension waits
    await workspace.write(`${file}.lock`, 'the dashboard');
    await view.locator('.discovery').first().getByRole('button').first().click();
    await workspace.write(file, (await workspace.read(file)).replace(/## Discoveries[^]*(?=## Files Modified)/, ''));
    await rm(workspace.path(`${file}.lock`));
    await says(editor, 'host.discoveryGone');
  });
});

test('changes the language of a document that is open', async ({ editor: { page, view, configure }, workspace }, testInfo) => {
  await workspace.review('approval_2_gift', 'gift-cards', 'specs/gift-cards/design.md', 'Gift cards: design', 9, { comments: [{ id: 'c', type: 'selection', selectedText: 'The code never expires.', lineNumber: 5, comment: 'Too short', timestamp: '2026-01-01T00:00:00Z' }] });
  await view.getByRole('tab', { name: 'Reviews: 3' }).click();
  await expect(view.getByRole('img', { name: 'Comments: 1' })).toBeVisible();
  await view.getByRole('button', { name: /^Gift cards: design/ }).click();
  await openThread(page);
  await expect(page.locator('.review-widget')).toContainText('Line 5');
  await configure({ 'specWorkflow.language': 'de' });
  await expect(page.locator('.codelens-decoration')).toHaveText(/Genehmigen.*Änderungen anfordern \(1\).*Ablehnen/);
  await expect(page.locator('.review-widget')).toContainText(await textOf('de', 'host.line', { line: '5' }));
  await expect(page.locator('.review-widget .author')).toHaveText('Kommentar');

  // Also when the comment is being edited, and that text stays
  const widget = page.locator('.review-widget');
  await widget.locator('.review-comment').hover();
  await widget.getByRole('button', { name: 'Edit Comment' }).click();
  await expect(widget.locator('.monaco-editor.focused')).toBeVisible();
  await page.keyboard.type('Half a text ');
  await configure({ 'specWorkflow.language': 'fr' });
  await expect(page.locator('.codelens-decoration')).toContainText('Approuver');
  await expect(widget).toContainText('Half a text');
  await widget.getByRole('button', { name: 'Cancel' }).click();
  await expect(widget.locator('.author')).toHaveText('Commentaire');
  await expect(widget).toContainText('Too short');
  await expect(widget).not.toContainText('Half a text');
  await page.screenshot({ path: testInfo.outputPath('german.png') });
});

test('a comment keeps its text when the agent changes the file meanwhile', async ({ editor: { page, view, command }, workspace }) => {
  await view.getByRole('tab', { name: 'Reviews: 3' }).click();
  await view.getByRole('button', { name: /^Gift cards: design/ }).click();
  await page.locator('.monaco-editor .view-line').filter({ hasText: 'never expires' }).click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await command('Spec Workflow: Add Comment');
  await expect(page.locator('.review-widget .monaco-editor.focused')).toBeVisible();
  await page.keyboard.type('Codes must expire');
  await workspace.write('specs/gift-cards/design.md', '# Design: Gift cards\n\nA new paragraph.\n\nAnd one more.\n\nThe code never expires.\n');
  await expect(page.locator('.monaco-editor .view-line').filter({ hasText: 'And one more' })).toBeVisible();
  await page.locator('.review-widget').getByRole('button', { name: 'Add Comment' }).click();
  await expect.poll(async () => (await workspace.stored('gift-cards', 'approval_2_gift')).comments).toMatchObject([{ selectedText: 'The code never expires.', comment: 'Codes must expire', lineNumber: 7 }]);
});

test('decides from the links above a document, once per double click', async ({ editor: { page, view }, workspace }) => {
  await view.getByRole('tab', { name: 'Reviews: 3' }).click();
  await view.getByRole('button', { name: /^Steering: product direction/ }).click();
  const links = page.locator('.codelens-decoration');
  await expect(links).toHaveText(/Approve.*Request changes.*Reject/);
  await page.waitForTimeout(1500);
  await links.getByRole('button', { name: 'Approve' }).or(links.locator('a', { hasText: 'Approve' })).first().dblclick();
  await expect(view.getByRole('tab', { name: 'Reviews: 2' })).toBeVisible();
  await expect(links).toHaveCount(0);
  await page.waitForTimeout(1500);
  await expect(page.locator('.monaco-dialog-box')).toHaveCount(0);
  // The only message of the extension
  await expect(page.getByRole('dialog', { name: 'source: Spec Workflow MCP' })).toHaveCount(1);
  await expect(message(page, 'Approved: Steering: product direction')).toBeVisible();
  expect(await workspace.stored('steering', 'approval_3_product')).toMatchObject({ status: 'approved', response: 'Approved in VS Code' });
  expect((await workspace.stored('gift-cards', 'approval_2_gift')).status).toBe('pending');

  // The text changes while the question is open: nothing is recorded
  await view.getByRole('button', { name: /^Gift cards: design/ }).click();
  await links.locator('a', { hasText: 'Reject' }).click();
  const input = page.locator('.quick-input-widget .quick-input-box input').first();
  await input.fill('Too simple');
  await workspace.write('specs/gift-cards/design.md', '# Another design\n');
  await input.press('Enter');
  await expect(page.locator('.notification-list-item').filter({ hasText: 'The document has changed' })).toBeVisible();
  expect((await workspace.stored('gift-cards', 'approval_2_gift')).status).toBe('pending');
});

test.describe('the plus sign next to a line', () => {
  const start = async ({ page, view }: Editor) => {
    await view.getByRole('tab', { name: 'Reviews: 3' }).click();
    await view.getByRole('button', { name: /^Gift cards: design/ }).click();
    await expect(page.locator('.codelens-decoration')).toBeVisible();
    const line = page.locator('.monaco-editor .view-line').filter({ hasText: 'never expires' });
    // The bar beside the line numbers shows a plus sign where the mouse is. VS Code draws it again now and then.
    const bar = page.locator('.comment-range-glyph').first();
    const field = page.locator('.review-widget .monaco-editor.focused');
    await expect(async () => {
      if (await field.isVisible()) return;
      const [at, beside] = [await line.boundingBox({ timeout: 1000 }), await bar.boundingBox({ timeout: 1000 })];
      if (!at || !beside) throw new Error('Not on screen yet');
      const [x, y] = [beside.x + beside.width / 2, at.y + at.height / 2];
      await page.mouse.move(x, y, { steps: 5 });
      await page.mouse.click(x, y);
      await expect(field).toBeVisible({ timeout: 5000 });
    }).toPass({ timeout: 45_000 });
    await page.keyboard.type('Codes must expire');
  };
  const comments = async (workspace: Workspace) => (await workspace.stored('gift-cards', 'approval_2_gift')).comments;
  const add = (page: Page) => page.locator('.review-widget').getByRole('button', { name: 'Add Comment' }).click();

  test('keeps the line when the agent adds text above it', async ({ editor, workspace }) => {
    const { page } = editor;
    await start(editor);
    await workspace.write('specs/gift-cards/design.md', '# Design: Gift cards\n\nA new paragraph.\n\nA gift card has a code and a balance.\n\nThe code never expires.\n');
    await expect(page.locator('.monaco-editor .view-line').filter({ hasText: 'A new paragraph' })).toBeVisible();
    await add(page);
    await expect.poll(() => comments(workspace)).toMatchObject([{ selectedText: 'The code never expires.', lineNumber: 7 }]);
    await expect(page.locator('.review-widget')).toContainText('Line 7');
  });

  test('asks for the line when the agent changes text above and below it', async ({ editor, workspace }) => {
    const { page } = editor;
    await start(editor);
    await workspace.write('specs/gift-cards/design.md', '# Design: Gift cards for everyone\n\nA new paragraph.\n\nA gift card has a code.\n\nThe code never expires.\n\nThe end is new.\n');
    await expect(page.locator('.monaco-editor .view-line').filter({ hasText: 'The end is new' })).toBeVisible();
    await add(page);
    const lines = page.locator('.quick-input-list .monaco-list-row');
    // Three lines of text, and the whole document
    await expect(lines).toHaveCount(4);
    await lines.filter({ hasText: 'The code never expires.' }).click();
    await expect.poll(() => comments(workspace)).toMatchObject([{ selectedText: 'The code never expires.', lineNumber: 7 }]);
    await expect(page.locator('.review-widget')).toContainText('Line 7');
  });

  test('keeps the comment when that question is cancelled', async ({ editor, workspace }) => {
    const { page } = editor;
    await start(editor);
    await workspace.write('specs/gift-cards/design.md', '# Another design\n\nThe end is new.\n');
    await expect(page.locator('.monaco-editor .view-line').filter({ hasText: 'The end is new' })).toBeVisible();
    await add(page);
    await expect(page.locator('.quick-input-list .monaco-list-row')).toHaveCount(4);
    await page.keyboard.press('Escape');
    await expect.poll(() => comments(workspace)).toMatchObject([{ type: 'general', comment: 'Codes must expire' }]);
  });

  test('keeps the old text and says so when the agent rewrites the line', async ({ editor, workspace }) => {
    const { page } = editor;
    await start(editor);
    await workspace.write('specs/gift-cards/design.md', '# Design: Gift cards\n\nA gift card has a code and a balance.\n\nThe code is valid for three years.\n');
    await expect(page.locator('.monaco-editor .view-line').filter({ hasText: 'three years' })).toBeVisible();
    await add(page);
    await expect.poll(() => comments(workspace)).toMatchObject([{ selectedText: 'The code never expires.' }]);
    await expect(page.locator('.notification-list-item').filter({ hasText: 'no longer in the document' })).toBeVisible();
    await expect(page.locator('.review-widget')).toContainText('The commented text has changed');
  });
});

test.describe('a document with unsaved changes', () => {
  const FILE = 'specs/gift-cards/design.md';
  const status = async (workspace: Workspace) => (await workspace.stored('gift-cards', 'approval_2_gift')).status;
  const openAndType = async ({ page, view }: Editor, name: RegExp, text: string) => {
    await view.getByRole('button', { name }).click();
    await expect(page.locator('.codelens-decoration')).toBeVisible();
    await page.locator('.monaco-editor .view-line').first().click();
    await page.keyboard.press(END);
    await page.keyboard.type(text);
    await expect(page.locator('.tab.dirty.active')).toHaveCount(1);
    await page.waitForTimeout(1500);
  };
  const versionOf = async (workspace: Workspace, file: string) => createHash('sha256').update(await workspace.read(file)).digest('base64url');
  const link = (page: Page, text: string) => page.locator('.codelens-decoration').first().locator('a', { hasText: text }).click();

  test('is saved before it is approved from the link above it', async ({ editor, workspace }) => {
    const { page, view } = editor;
    const before = await workspace.read(FILE);
    await view.getByRole('tab', { name: 'Reviews: 3' }).click();
    await openAndType(editor, /^Gift cards: design/, 'Added by hand.');
    await link(page, 'Approve');
    const dialog = page.locator('.monaco-dialog-box');
    await expect(dialog).toContainText('unsaved changes');
    await expect(dialog).not.toContainText('have not opened');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    expect(await status(workspace)).toBe('pending');
    expect(await workspace.read(FILE)).toBe(before);
    await expect(page.locator('.tab.dirty')).toHaveCount(1);

    // Right after the last key
    await page.keyboard.press(END);
    await page.keyboard.type(' And more.');
    await link(page, 'Approve');
    await expect(dialog).toContainText('unsaved changes');
    await expect(dialog).toContainText('.spec-workflow/specs/gift-cards/design.md');
    await dialog.getByRole('button', { name: 'Save and approve' }).click();
    await expect.poll(() => status(workspace)).toBe('approved');
    expect(await workspace.read(FILE)).toBe(`${before}Added by hand. And more.`);
    expect((await workspace.stored('gift-cards', 'approval_2_gift')).documentVersion).toBe(await versionOf(workspace, FILE));
  });

  test('is found in a split view that is not in use, from the side bar', async ({ editor, workspace }) => {
    const { page, view, command } = editor;
    await view.getByRole('tab', { name: 'Reviews: 3' }).click();
    await openAndType(editor, /^Gift cards: design/, 'Added by hand.');
    await command('View: Split Editor Right');
    await expect(page.locator('.tab.dirty')).toHaveCount(2);
    // The view in use shows another document now
    await view.getByRole('button', { name: /^Steering: product direction/ }).click();
    await expect(page.getByRole('tab', { name: /product\.md/ })).toBeVisible();
    await view.getByRole('button', { name: 'Approve: Gift cards: design' }).click();
    await page.locator('.monaco-dialog-box').getByRole('button', { name: 'Save and approve' }).click();
    await expect.poll(() => status(workspace)).toBe('approved');
    expect(await workspace.read(FILE)).toContain('Added by hand.');
  });

  test('is named when several are approved at once', async ({ editor, workspace }) => {
    const { page, view } = editor;
    await view.getByRole('tab', { name: 'Reviews: 3' }).click();
    await openAndType(editor, /^Gift cards: design/, 'Added by hand.');
    await view.getByRole('button', { name: 'Select' }).click();
    await view.getByRole('checkbox', { name: 'Select Gift cards: design' }).check();
    await view.getByRole('checkbox', { name: 'Select Order tracking: requirements' }).check();
    await view.getByRole('button', { name: 'Approve', exact: true }).click();
    const dialog = page.locator('.monaco-dialog-box');
    await expect(dialog).toContainText(/unsaved changes[^:]*:\s*\u2022 Gift cards: design\s+\S*gift-cards\/design\.md\s*(?!\u2022)/);
    await dialog.getByRole('button', { name: 'Save and approve' }).click();
    await expect(view.getByRole('tab', { name: 'Reviews: 1' })).toBeVisible();
    expect(await workspace.read(FILE)).toContain('Added by hand.');
    expect(await workspace.stored('gift-cards', 'approval_2_gift')).toMatchObject({ status: 'approved', documentVersion: await versionOf(workspace, FILE) });
  });

  test('stays undecided when it cannot be saved', async ({ editor, workspace }) => {
    const { page, view } = editor;
    await view.getByRole('tab', { name: 'Reviews: 3' }).click();
    await openAndType(editor, /^Gift cards: design/, 'Added by hand.');
    // The agent was faster, so VS Code refuses to save
    await workspace.write(FILE, '# Another design\n\nBy the agent.\n');
    await page.waitForTimeout(1500);
    await link(page, 'Approve');
    await page.locator('.monaco-dialog-box').getByRole('button', { name: 'Save and approve' }).click();
    await expect(page.locator('.notification-list-item').filter({ hasText: 'No decision was recorded' })).toBeVisible();
    expect(await status(workspace)).toBe('pending');
    expect(await workspace.read(FILE)).toBe('# Another design\n\nBy the agent.\n');
    await expect(page.locator('.monaco-editor .view-line').filter({ hasText: 'Added by hand.' })).toBeVisible();
  });

  test('can be rejected as it is, and keeps the changes', async ({ editor, workspace }) => {
    const { page, view } = editor;
    const before = await workspace.read(FILE);
    await view.getByRole('tab', { name: 'Reviews: 3' }).click();
    await openAndType(editor, /^Gift cards: design/, 'Added by hand.');
    await link(page, 'Reject');
    const input = page.locator('.quick-input-widget .quick-input-box input').first();
    await input.fill('Too simple');
    await input.press('Enter');
    await expect.poll(() => status(workspace)).toBe('rejected');
    expect(await workspace.read(FILE)).toBe(before);
    await expect(page.locator('.tab.dirty')).toHaveCount(1);
    await expect(page.locator('.monaco-editor .view-line').filter({ hasText: 'Added by hand.' })).toBeVisible();
  });

  test('is saved before changes are requested, and the comments fit the saved text', async ({ editor, workspace }) => {
    const { page, view, command } = editor;
    await view.getByRole('tab', { name: 'Reviews: 3' }).click();
    await view.getByRole('button', { name: /^Gift cards: design/ }).click();
    await page.locator('.monaco-editor .view-line').filter({ hasText: 'never expires' }).click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Shift+End');
    await command('Spec Workflow: Add Comment');
    await expect(page.locator('.review-widget .monaco-editor.focused')).toBeVisible();
    await page.keyboard.type('Codes must expire');
    await page.locator('.review-widget').getByRole('button', { name: 'Add Comment' }).click();
    await expect(page.locator('.review-widget')).toContainText('Line 5');
    await page.locator('.monaco-editor .view-line').first().click();
    await page.keyboard.press('Home');
    await page.keyboard.type('New first line.\n\n');
    await expect(page.locator('.review-widget')).toContainText('Line 7');
    await link(page, 'Request changes');
    await page.locator('.monaco-dialog-box').getByRole('button', { name: 'Save and request changes' }).click();
    const input = page.locator('.quick-input-widget .quick-input-box input').first();
    await expect(input).toBeVisible();
    await input.press('Enter');
    await expect.poll(() => status(workspace)).toBe('needs-revision');
    const lines = (await workspace.read(FILE)).split('\n');
    const { comments: [comment], documentVersion } = await workspace.stored('gift-cards', 'approval_2_gift');
    expect(comment).toMatchObject({ lineNumber: 7, selectedText: 'The code never expires.' });
    expect(lines[comment.lineNumber - 1]).toBe(comment.selectedText);
    expect(documentVersion).toBe(await versionOf(workspace, FILE));
  });
});

test('does not call a document unread after it was opened, read and commented on', async ({ editor: { page, view, command } }) => {
  await view.getByRole('tab', { name: 'Reviews: 3' }).click();
  await view.getByRole('button', { name: /^Gift cards: design/ }).click();
  await page.locator('.monaco-editor .view-line').filter({ hasText: 'never expires' }).click();
  await page.waitForTimeout(1500);
  await command('Spec Workflow: Add Comment');
  await expect(page.locator('.review-widget .monaco-editor.focused')).toBeVisible();
  await page.keyboard.type('Codes must expire');
  await page.locator('.review-widget').getByRole('button', { name: 'Add Comment' }).click();
  await expect(view.getByRole('img', { name: 'Comments: 1' })).toBeVisible();
  await page.waitForTimeout(1500);
  await page.locator('.codelens-decoration').locator('a', { hasText: 'Approve' }).click();
  const dialog = page.locator('.monaco-dialog-box');
  await expect(dialog).toContainText('Unsent comments: 1');
  await expect(dialog).not.toContainText('have not opened');
});

test('comments on a document and asks for changes', async ({ editor: { page, view, command }, workspace }) => {
  await view.getByRole('tab', { name: 'Reviews: 3' }).click();
  await view.getByRole('button', { name: /^Gift cards: design/ }).click();
  await expect(page.getByRole('tab', { name: /design\.md/ })).toBeVisible();
  // Select the last sentence
  await page.locator('.monaco-editor .view-line').filter({ hasText: 'never expires' }).click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await command('Spec Workflow: Add Comment');
  await expect(page.locator('.review-widget .monaco-editor.focused')).toBeVisible();
  await page.keyboard.type('Codes must expire after 3 years');
  await page.locator('.review-widget').getByRole('button', { name: 'Add Comment' }).click();
  await expect.poll(async () => (await workspace.stored('gift-cards', 'approval_2_gift')).comments).toMatchObject([
    { type: 'selection', selectedText: 'The code never expires.', comment: 'Codes must expire after 3 years', lineNumber: 5 },
  ]);
  await expect(view.getByRole('img', { name: 'Comments: 1' })).toBeVisible();
  await expect(page.locator('.codelens-decoration')).toContainText('Request changes (1)');

  // Approving would drop the comment, so it asks first
  await command('Spec Workflow: Review Actions');
  await page.locator('.quick-input-list .monaco-list-row').filter({ hasText: 'Approve' }).click();
  await page.locator('.monaco-dialog-box').getByRole('button', { name: 'Request changes' }).click();
  await expect.poll(async () => (await workspace.stored('gift-cards', 'approval_2_gift')).status).toBe('needs-revision');
  const saved = await workspace.stored('gift-cards', 'approval_2_gift');
  expect(saved.response).toContain('1. "The code never expires.": Codes must expire after 3 years');
  await expect(view.getByRole('tab', { name: 'Reviews: 2' })).toBeVisible();
});

test('edits and deletes a saved comment', async ({ editor: { page, view }, workspace }) => {
  const comments = [{ id: 'c1', text: 'From an older version', selectedText: 'The code never expires.', startLine: 5, endLine: 5, lineNumber: 5, timestamp: '2026-01-01T00:00:00Z' }];
  await workspace.review('approval_2_gift', 'gift-cards', 'specs/gift-cards/design.md', 'Gift cards: design', 9, { comments });
  await view.getByRole('tab', { name: 'Reviews: 3' }).click();
  await expect(view.getByRole('img', { name: 'Comments: 1' })).toBeVisible();
  await view.getByRole('button', { name: /^Gift cards: design/ }).first().click();
  await openThread(page);
  const widget = page.locator('.review-widget');
  await expect(widget).toContainText('From an older version');
  await widget.locator('.review-comment').hover();
  await widget.getByRole('button', { name: 'Edit Comment' }).click();
  await expect(page.locator('.review-widget .monaco-editor.focused')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Now with a new text');
  await widget.getByRole('button', { name: 'Save' }).click();
  await expect.poll(async () => (await workspace.stored('gift-cards', 'approval_2_gift')).comments).toMatchObject([{ id: 'c1', comment: 'Now with a new text' }]);
  await widget.locator('.review-comment').hover();
  await widget.getByRole('button', { name: 'Delete Comment' }).click();
  await page.locator('.monaco-dialog-box').getByRole('button', { name: 'Delete comment' }).click();
  await expect.poll(async () => (await workspace.stored('gift-cards', 'approval_2_gift')).comments).toEqual([]);
});

test('decides several reviews at once', async ({ editor: { page, view }, workspace }) => {
  await view.getByRole('tab', { name: 'Reviews: 3' }).click();
  await view.getByRole('button', { name: 'Select' }).click();
  await view.getByRole('checkbox', { name: 'Select Gift cards: design' }).check();
  await view.getByRole('checkbox', { name: 'Select Order tracking: requirements' }).check();
  await view.getByRole('button', { name: 'Reject', exact: true }).click();
  const input = page.locator('.quick-input-widget .quick-input-box input').first();
  await expect(input).toBeVisible();
  await input.press('Enter');
  await expect(page.locator('.quick-input-widget')).toContainText('Write a text for the agent.');
  await input.fill('The scope changed');
  await input.press('Enter');
  await expect(view.getByRole('tab', { name: 'Reviews: 1' })).toBeVisible();
  for (const [group, id] of [['gift-cards', 'approval_2_gift'], ['order-tracking', 'approval_1_order']] as const) {
    expect(await workspace.stored(group, id)).toMatchObject({ status: 'rejected', response: 'The scope changed' });
  }
});

test('brings comments back into an open document when several decisions are undone', async ({ editor: { page, view }, workspace }) => {
  await workspace.review('approval_2_gift', 'gift-cards', 'specs/gift-cards/design.md', 'Gift cards: design', 9, { comments: [{ id: 'c', type: 'general', comment: 'Too short', timestamp: '2026-01-01T00:00:00Z' }] });
  await view.getByRole('tab', { name: 'Reviews: 3' }).click();
  await view.getByRole('button', { name: /^Gift cards: design/ }).click();
  const links = page.locator('.codelens-decoration');
  await expect(links).toContainText('Request changes (1)');
  await view.getByRole('button', { name: 'Select' }).click();
  await view.getByRole('checkbox', { name: 'Select Gift cards: design' }).check();
  await view.getByRole('checkbox', { name: 'Select Order tracking: requirements' }).check();
  await view.getByRole('button', { name: 'Reject', exact: true }).click();
  const input = page.locator('.quick-input-widget .quick-input-box input').first();
  await input.fill('The scope changed');
  await input.press('Enter');
  await expect(links).toHaveCount(0);
  await page.locator('.notification-list-item').filter({ hasText: 'Rejected: Documents: 2' }).getByRole('button', { name: 'Undo' }).click();
  await expect(links).toContainText('Request changes (1)');
  expect((await workspace.stored('gift-cards', 'approval_2_gift')).comments).toMatchObject([{ comment: 'Too short' }]);
});

test('asks what should change before any of several reviews is sent', async ({ editor: { page, view }, workspace }) => {
  await workspace.review('approval_2_gift', 'gift-cards', 'specs/gift-cards/design.md', 'Gift cards: design', 9, { comments: [{ id: 'c', type: 'general', comment: 'Too short', timestamp: '2026-01-01T00:00:00Z' }] });
  await view.getByRole('tab', { name: 'Reviews: 3' }).click();
  await expect(view.getByRole('img', { name: 'Comments: 1' })).toBeVisible();
  await view.getByRole('button', { name: 'Select' }).click();
  await view.getByRole('checkbox', { name: 'Select Gift cards: design' }).check();
  await view.getByRole('checkbox', { name: 'Select Order tracking: requirements' }).check();
  await view.getByRole('button', { name: 'Approve', exact: true }).click();
  await page.locator('.monaco-dialog-box').getByRole('button', { name: 'Request changes' }).click();
  const input = page.locator('.quick-input-widget .quick-input-box input').first();
  await expect(input).toBeVisible();
  await input.press('Enter');
  await expect(page.locator('.quick-input-widget')).toContainText('Write a text for the agent.');
  const stored = () => Promise.all([workspace.stored('gift-cards', 'approval_2_gift'), workspace.stored('order-tracking', 'approval_1_order')]);
  expect((await stored()).map(({ status }) => status)).toEqual(['pending', 'pending']);
  await input.fill('Use our template');
  await input.press('Enter');
  await expect(view.getByRole('tab', { name: 'Reviews: 1' })).toBeVisible();
  const [gift, order] = await stored();
  expect(gift).toMatchObject({ status: 'needs-revision', comments: [{ comment: 'Use our template' }, { comment: 'Too short' }] });
  expect(order).toMatchObject({ status: 'needs-revision', comments: [{ comment: 'Use our template' }] });
});

test('writes messages of the shared server code to its log', async ({ editor: { page, view, log }, workspace }) => {
  // A file where the folder for snapshots should be
  await workspace.write('approvals/gift-cards/.snapshots', 'x');
  await view.getByRole('tab', { name: 'Reviews: 3' }).click();
  await view.getByRole('button', { name: 'Approve: Gift cards: design' }).click();
  await page.locator('.monaco-dialog-box').getByRole('button', { name: 'Approve anyway' }).click();
  await expect(view.getByRole('tab', { name: 'Reviews: 2' })).toBeVisible();
  await expect.poll(log).toMatch(/\[warning\] Failed to record the snapshot for approval approval_2_gift: .*Error: E[A-Z]+/);
});

for (const filePath of ['.env', '.cursor/mcp.json']) test(`says why ${filePath} cannot be reviewed`, async ({ editor: { page, view }, workspace }) => {
  await mkdir(dirname(join(workspace.folder, filePath)), { recursive: true });
  await writeFile(join(workspace.folder, filePath), 'TOKEN=x');
  await workspace.review('approval_9_env', 'gift-cards', '', 'Settings', 1, { filePath });
  await view.getByRole('tab', { name: 'Reviews: 4' }).click();
  await view.getByRole('listitem').filter({ hasText: 'Settings' }).getByRole('button').first().click();
  await expect(page.locator('.notification-list-item').filter({ hasText: 'its name starts with a dot' })).toBeVisible();
  await expect(page.getByRole('tab', { name: basename(filePath) })).toHaveCount(0);
});

test('follows a shared folder behind a link, and only announces what is new there', async ({ editor: { page, view, configure }, workspace }) => {
  const outside = join(workspace.folder, '..');
  const shared = new Workspace(join(outside, 'shared'));
  await shared.review('approval_7_old', 'loyalty', 'specs/loyalty/design.md', 'Loyalty: design', 5);
  await shared.write('specs/loyalty/design.md', '# Design\n', 5);
  await mkdir(join(outside, 'team'));
  await symlink(shared.path(''), join(outside, 'team', '.spec-workflow'), 'junction');
  await configure({ 'specWorkflow.workflowRoot': '../team' });
  await expect(view.getByRole('tab', { name: 'Reviews: 1' })).toBeVisible();
  await view.getByRole('tab', { name: 'Reviews: 1' }).click();
  await expect(view.locator('.elsewhere')).toContainText(/Folder: .*[\\/]team$/);
  await page.waitForTimeout(1500);
  await expect(page.locator('.notification-list-item').filter({ hasText: /Review requested|New reviews/ })).toHaveCount(0);
  await shared.review('approval_8_new', 'loyalty', 'specs/loyalty/design.md', 'Loyalty: second design', 0);
  await expect(page.locator('.notification-list-item').filter({ hasText: 'Review requested: Loyalty: second design' })).toBeVisible();
});

test('shows the folders of the project, not those that a link in it leads to', async ({ editor: { view, configure }, workspace }) => {
  const outside = join(workspace.folder, '..');
  const team = new Workspace(join(outside, 'team'));
  await mkdir(join(outside, 'elsewhere', 'notes'), { recursive: true });
  await team.write('archive/specs/loyalty/design.md', '# Design\n');
  await symlink(join(outside, 'elsewhere'), team.path('specs'), 'junction');
  await configure({ 'specWorkflow.workflowRoot': '../team' });
  await view.getByRole('tab', { name: 'Specs' }).click();
  await expect(view.getByRole('button', { name: /^Active\s*0$/ })).toBeVisible();
  await view.getByRole('button', { name: /^Archived/ }).click();
  await expect(view.getByRole('button', { name: /Loyalty/ })).toBeVisible();
});

test('changes a task, blocks one with a reason and copies a prompt', async ({ editor: { app, page, view }, workspace }) => {
  const file = 'specs/checkout-redesign/tasks.md';
  await view.getByRole('tab', { name: 'Tasks' }).click();
  await view.getByRole('combobox', { name: 'Spec' }).selectOption({ label: 'Checkout redesign' });
  await view.getByRole('combobox', { name: 'Status of task 2: In progress' }).selectOption('completed');
  await expect(view.getByText('2 of 4 done')).toBeVisible();
  expect(await workspace.read(file)).toContain('- [x] 2. Build the payment form');
  // A task without details can be changed as well
  await view.getByRole('combobox', { name: 'Status of task 4: To do' }).selectOption('blocked');
  const input = page.locator('.quick-input-widget .quick-input-box input').first();
  await expect(input).toBeVisible();
  await input.press('Escape');
  await expect(view.getByRole('combobox', { name: 'Status of task 4: To do' })).toHaveValue('pending');
  await view.getByRole('combobox', { name: 'Status of task 4: To do' }).selectOption('blocked');
  await input.fill('Waiting for the texts');
  await input.press('Enter');
  await expect(view.getByText('Blocked by: Waiting for the texts')).toBeVisible();
  expect(await workspace.read(file)).toContain('_Blocked: Waiting for the texts_');
  await view.getByRole('button', { name: 'Copy prompt: 3' }).click();
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toContain('Send the confirmation email');
});

test('archives a spec and restores it', async ({ editor: { page, view } }) => {
  await view.getByRole('tab', { name: 'Specs' }).click();
  await view.getByRole('button', { name: /Checkout redesign/ }).click();
  await view.getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(view.getByRole('button', { name: 'Archived 2' })).toBeVisible();
  await page.locator('.notification-list-item').filter({ hasText: 'Archived: checkout-redesign' }).getByRole('button', { name: 'Undo' }).click();
  await expect(view.getByRole('button', { name: 'Archived 1' })).toBeVisible();
  await expect(view.getByRole('button', { name: /Checkout redesign/ })).toBeVisible();
});

test('does not announce the reviews of a spec that was archived and brought back', async ({ editor: { page, view } }) => {
  await view.getByRole('tab', { name: 'Specs' }).click();
  await view.getByRole('button', { name: /Gift cards/ }).click();
  await view.getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(view.getByRole('tab', { name: 'Reviews: 2' })).toBeVisible();
  await page.locator('.notification-list-item').filter({ hasText: 'Archived: gift-cards' }).getByRole('button', { name: 'Undo' }).click();
  await expect(view.getByRole('tab', { name: 'Reviews: 3' })).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(page.locator('.notification-list-item').filter({ hasText: 'Review requested' })).toHaveCount(0);
});

test('shows a new review at once, also while its message is open', async ({ editor: { page, view }, workspace }) => {
  await workspace.review('approval_4_new', 'checkout-redesign', 'specs/checkout-redesign/design.md', 'Checkout redesign: design', 0);
  await expect(view.getByRole('tab', { name: 'Reviews: 4' })).toBeVisible();
  const message = page.locator('.notification-list-item').filter({ hasText: 'Review requested: Checkout redesign: design' });
  await expect(message).toBeVisible();
  await message.getByRole('button', { name: 'Open review' }).click();
  await expect(view.getByRole('tab', { name: 'Reviews: 4' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: /design\.md/ })).toBeVisible();
});

test('shows text from files as text', async ({ editor: { page, view, problems }, workspace }) => {
  const evil = '<img src=x onerror="document.body.dataset.hacked=1"><script>document.body.dataset.hacked=1</script>';
  const link = '[click](https://example.com/) https://example.com/ <https://example.com/> <file:///etc/hosts>';
  await workspace.review('approval_9_evil', 'gift-cards', 'specs/gift-cards/requirements.md', evil, 100, { comments: [{ id: 'c', type: 'general', comment: `${evil} ${link}`, timestamp: '2026-01-01T00:00:00Z' }] });
  await workspace.write('specs/evil/tasks.md', `# Tasks\n\n- [ ] 1. ${evil}\n  - ${evil}\n`);
  await expect(view.getByText(evil).first()).toBeVisible();
  await view.getByRole('tab', { name: 'Tasks' }).click();
  await view.getByRole('combobox', { name: 'Spec' }).selectOption('evil');
  await view.getByRole('button', { name: /onerror/ }).click();
  await expect(view.locator('dl.details')).toContainText('<script>');
  await view.getByRole('tab', { name: 'Reviews: 4' }).click();
  await view.getByRole('listitem').first().getByRole('button', { name: /^<img/ }).click();
  await openThread(page);
  await expect(page.locator('.review-widget')).toContainText(link);
  expect(await page.locator('.review-widget .comment-body').locator('a, img').count()).toBe(0);
  expect(await view.locator('body').getAttribute('data-hacked')).toBeNull();
  expect(await view.locator('img').count()).toBe(0);
  expect(problems).toEqual([]);
});

test('shows discoveries, saves what a person decides and finds them again', async ({ editor: { view, problems }, workspace }) => {
  const file = 'specs/checkout-redesign/Implementation Logs/task-2_20260102_abd.md';
  const requirements = await workspace.read('specs/checkout-redesign/requirements.md');
  await workspace.discoveries(file, 'abd-2', 'Built the payment form', '<img src=x onerror="document.body.dataset.hacked=1"> [click](https://example.com/)');
  await workspace.discoveries('specs/gift-cards/Implementation Logs/task-2_20260102_abe.md', 'abe-2', 'Built the balance');
  await view.getByRole('tab', { name: 'Logs: 2 new discoveries' }).click();
  await view.getByRole('combobox', { name: 'Spec' }).selectOption({ label: 'Checkout redesign (1 new)' });
  const row = view.getByRole('button', { name: /^Built the payment form/ });
  await expect(row).toContainText('1 new discovery');
  await expect(view.getByRole('button', { name: /^Added the payment table/ })).not.toContainText('discover');

  await view.getByRole('combobox', { name: 'Discoveries' }).selectOption('New discoveries');
  await expect(view.getByRole('button', { name: /^Added the payment table/ })).toHaveCount(0);
  await row.click();
  const [first, second] = [view.locator('.discovery').first(), view.locator('.discovery').last()];
  await expect(first).toContainText('Affects: Requirements, 1');
  await expect(first).toContainText('Allow 3 seconds for the bank');
  await expect(first).toContainText('<img src=x onerror=');
  await expect(view.locator('.details').locator('img, a')).toHaveCount(0);
  await expect(second.getByRole('button')).toHaveText(['Change choice']);

  // With the keyboard, which goes on at the button that takes the place of the three
  await first.getByRole('button', { name: 'Plan should change' }).press('Enter');
  await expect(first.getByRole('button', { name: 'Change choice' })).toBeFocused();
  await expect(first).toContainText('Plan should change');
  expect(await workspace.read(file)).toContain('- **Proposal:** Allow 3 seconds for the bank\n- **Decision:** plan-change\n- **Decided:** ');
  await expect(view.getByRole('tab', { name: 'Logs: 1 new discovery' })).toBeVisible();
  // It is not new any more, and still does not disappear under the hand of the person
  await expect(row).toContainText('Plan should change');
  await expect(row).not.toContainText('discover');

  // Nothing is written without another choice
  const before = await workspace.read(file);
  await second.getByRole('button', { name: 'Change choice' }).click();
  await expect(second.getByRole('button', { pressed: true })).toHaveText('Only a detail');
  await second.getByRole('button', { name: 'Cancel' }).click();
  await expect(second.getByRole('button')).toHaveText(['Change choice']);
  await second.getByRole('button', { name: 'Change choice' }).click();
  await second.getByRole('button', { name: 'Only a detail' }).press('Enter');
  await expect(second.getByRole('button', { name: 'Change choice' })).toBeFocused();
  expect(await workspace.read(file)).toBe(before);

  // An open choice survives other news
  await second.getByRole('button', { name: 'Change choice' }).click();
  await workspace.discoveries('specs/gift-cards/Implementation Logs/task-3_20260103_abf.md', 'abf-3', 'Built the code');
  await expect(view.getByRole('tab', { name: 'Logs: 2 new discoveries' })).toBeVisible();
  await second.getByRole('button', { name: 'Not right' }).click();
  await expect(second.getByRole('button')).toHaveText(['Change choice']);
  await expect(second).toContainText('Not right');
  expect((await workspace.read(file)).match(/\*\*Decision:\*\* .*/g)).toEqual(['**Decision:** plan-change', '**Decision:** not-right']);

  await view.getByRole('combobox', { name: 'Discoveries' }).selectOption('Plan should change');
  await expect(row).toBeVisible();
  await view.getByRole('combobox', { name: 'Discoveries' }).selectOption('New discoveries');
  await expect(row).toHaveCount(0);
  expect(await workspace.read('specs/checkout-redesign/requirements.md')).toBe(requirements);
  expect(await view.locator('body').getAttribute('data-hacked')).toBeNull();
  expect(problems).toEqual([]);
});

test('marks a plan that should change next to new discoveries, and explains the choices', async ({ editor: { page, view, problems }, workspace }) => {
  await workspace.discoveries('specs/checkout-redesign/Implementation Logs/task-2_20260102_abd.md', 'abd-2', 'Built the payment form');
  await view.getByRole('tab', { name: 'Logs: 1 new discovery' }).click();
  await view.getByRole('combobox', { name: 'Spec' }).selectOption({ label: 'Checkout redesign (1 new)' });
  const row = view.getByRole('button', { name: /^Built the payment form/ });
  await row.click();
  const [first, second] = [view.locator('.discovery').first(), view.locator('.discovery').last()];
  const shown = view.locator('.tooltip:popover-open');
  const group = first.getByRole('group');
  const meaning = {
    'Plan should change': 'True, but the requirements or the design still need an update.',
    'Only a detail': 'True, but the plan can stay as it is.',
    'Not right': 'The evidence does not support this discovery.',
  };
  for (const [name, text] of Object.entries(meaning)) {
    const button = group.getByRole('button', { name, exact: true });
    await expect(button).toHaveAccessibleDescription(text);
    await button.hover();
    await expect(shown).toHaveText(text);
  }
  // Inside the view: a simulated mouse that leaves an embedded page does not tell it
  await row.hover();
  await expect(shown).toHaveCount(0);
  await row.focus();
  for (const text of Object.values(meaning)) {
    await page.keyboard.press('Tab');
    await expect(shown).toHaveText(text);
  }
  await page.keyboard.press('Escape');
  await expect(shown).toHaveCount(0);

  await second.getByRole('button', { name: 'Change choice' }).click();
  await second.getByRole('button', { name: 'Plan should change' }).click();
  await expect(row).toContainText('Plan should change');
  await expect(row).toContainText('1 new discovery');
  await second.getByRole('button', { name: 'Change choice' }).click();
  await second.getByRole('button', { name: 'Not right' }).click();
  await first.getByRole('button', { name: 'Only a detail' }).click();
  await expect(row).toContainText('2 discoveries');
  await expect(row).not.toContainText('Plan should change');
  expect(problems).toEqual([]);
});

test('says when a decision on a discovery is not saved', async ({ editor: { page, view }, workspace }) => {
  test.skip(process.platform === 'win32', 'folders cannot be made read-only that way');
  const folder = 'specs/checkout-redesign/Implementation Logs';
  await workspace.discoveries(`${folder}/task-2_20260102_abd.md`, 'abd-2', 'Built the payment form');
  await view.getByRole('tab', { name: 'Logs: 1 new discovery' }).click();
  await view.getByRole('combobox', { name: 'Spec' }).selectOption({ label: 'Checkout redesign (1 new)' });
  await view.getByRole('button', { name: /^Built the payment form/ }).click();
  const first = view.locator('.discovery').first();
  await chmod(workspace.path(folder), 0o555);
  try {
    await first.getByRole('button', { name: 'Only a detail' }).click();
    await expect(message(page, 'did not work')).toBeVisible();
    await expect(first).toContainText('New');
  } finally {
    await chmod(workspace.path(folder), 0o755);
  }
  await first.getByRole('button', { name: 'Only a detail' }).click();
  await expect(first.getByRole('button')).toHaveText(['Change choice']);
});

test('shows the new text when a discovery changed before the decision on it was saved', async ({ editor: { page, view }, workspace }) => {
  const file = 'specs/checkout-redesign/Implementation Logs/task-2_20260102_abd.md';
  await workspace.discoveries(file, 'abd-2', 'Built the payment form');
  await view.getByRole('tab', { name: 'Logs: 1 new discovery' }).click();
  await view.getByRole('combobox', { name: 'Spec' }).selectOption({ label: 'Checkout redesign (1 new)' });
  await view.getByRole('button', { name: /^Built the payment form/ }).click();
  const second = view.locator('.discovery').last();
  await second.getByRole('button', { name: 'Change choice' }).click();
  // The dashboard is writing the file at this moment, so the extension waits
  const changed = (await workspace.read(file)).replace('Reuse it', 'Write a new one');
  await workspace.write(`${file}.lock`, 'the dashboard');
  await second.getByRole('button', { name: 'Not right' }).click();
  await workspace.write(file, changed);
  await rm(workspace.path(`${file}.lock`));
  await expect(message(page, 'Your choice was not saved: This discovery has changed.')).toBeVisible();
  await expect(second).toContainText('Write a new one');
  expect(await workspace.read(file)).toBe(changed);

  await second.getByRole('button', { name: 'Not right' }).click();
  await expect(second.getByRole('button')).toHaveText(['Change choice']);
  expect(await workspace.read(file)).toContain('- **Proposal:** Write a new one\n- **Decision:** not-right\n');
});

test('shows review texts as plain text in messages and dialogs', async ({ editor: { page, view }, workspace }) => {
  const title = '[Read this first](https://example.com/) [or this](https://example.org/)';
  await workspace.review('approval_0_link', 'gift-cards', 'specs/gift-cards/requirements.md', title, 200, { comments: [{ id: 'c', type: 'general', comment: title, timestamp: '2026-01-01T00:00:00Z' }] });
  const message = page.locator('.notification-list-item').filter({ hasText: 'Read this first' });
  await expect(message).toContainText('Review requested: [Read this first]');
  await expect(message.locator('.notification-list-item-message a')).toHaveCount(0);

  await view.getByRole('tab', { name: 'Reviews: 4' }).click();
  await view.getByRole('button', { name: /^Approve: \[Read this first\]/ }).click();
  const dialog = page.locator('.monaco-dialog-box');
  await expect(dialog).toContainText('[Read this first]');
  await expect(dialog.locator('a[href], .dialog-message-text a')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  // A file that is gone: the text of the error comes from the review as well
  await workspace.review('approval_0_link', 'gift-cards', `${title}.md`, title, 200);
  await view.getByRole('button', { name: /^\[Read this first\]/ }).click();
  const problem = page.locator('.notification-list-item').filter({ hasText: 'File not found' });
  await expect(problem).toContainText('[Read this first]');
  await expect(problem.locator('.notification-list-item-message a')).toHaveCount(0);
});

test('finds a spec by its name', async ({ editor: { view } }) => {
  await view.getByRole('tab', { name: 'Specs' }).click();
  await view.getByRole('searchbox', { name: 'Search specs' }).fill('gift');
  await expect(view.getByRole('button', { name: /Gift cards/ })).toBeVisible();
  await expect(view.getByRole('button', { name: /Checkout redesign/ })).toHaveCount(0);
});

test('opens the tasks at the blocked one', async ({ editor: { view }, workspace }) => {
  const tasks = Array.from({ length: 60 }, (_, i) => `- [${i === 44 ? '~' : ' '}] ${i + 1}. Step ${i + 1}\n${i === 44 ? '  - _Blocked: Waiting for a key_\n' : ''}`);
  await workspace.write('specs/gift-cards/tasks.md', `# Tasks\n\n${tasks.join('\n')}`);
  await view.getByRole('tab', { name: 'Tasks' }).click();
  await view.getByRole('combobox', { name: 'Spec' }).selectOption({ label: 'Gift cards' });
  await expect(view.getByRole('combobox', { name: 'Status of task 45: Blocked' })).toBeInViewport();
  await expect(view.getByRole('combobox', { name: 'Status of task 1: To do' })).not.toBeInViewport();
});

test('does not call a document missing that it cannot read', async ({ editor: { page, view, command }, workspace }, testInfo) => {
  test.skip(process.platform === 'win32', 'files cannot be made unreadable that way');
  const closed = ['steering/product.md', 'specs/checkout-redesign/design.md', 'specs/checkout-redesign/tasks.md'].map((file) => workspace.path(file));
  await workspace.write('steering/structure.md', '# Structure\n');
  for (const file of closed) await chmod(file, 0);
  await command('Spec Workflow: Refresh');
  const cannot = 'The document cannot be read right now.';

  await view.getByRole('tab', { name: 'Steering' }).click();
  const product = view.getByRole('button', { name: /^Product/ });
  await expect(product).toContainText('Cannot be read');
  // The prompt to write what is missing
  await expect(view.getByRole('button', { name: 'Copy prompt' })).toHaveCount(0);
  await product.click();
  await expect(message(page, cannot)).toBeVisible();
  await closeMessage(page, cannot);

  await view.getByRole('tab', { name: 'Specs' }).click();
  await view.getByRole('button', { name: /^Checkout redesign/ }).click();
  await expect(view.getByRole('button', { name: /^Checkout redesign/ })).toContainText('Cannot be read');
  await expect(view.getByRole('button', { name: /^Design/ })).toContainText('Cannot be read');
  await page.screenshot({ path: testInfo.outputPath('unreadable.png') });
  await view.getByRole('button', { name: /^Design/ }).click();
  await expect(message(page, cannot)).toBeVisible();
  await view.getByRole('button', { name: 'Show tasks' }).click();
  await expect(view.getByText(cannot)).toBeVisible();

  for (const file of closed) await chmod(file, 0o644);
  await command('Spec Workflow: Refresh');
  await expect(view.getByText('1 of 4 done')).toBeVisible();
});

test('works with the keyboard', async ({ editor: { view } }) => {
  await view.getByRole('tab', { name: 'Overview' }).focus();
  await view.getByRole('tab', { name: 'Overview' }).press('ArrowRight');
  await expect(view.getByRole('tab', { name: 'Reviews: 3' })).toBeFocused();
  await view.getByRole('tab', { name: 'Reviews: 3' }).press('End');
  await expect(view.getByRole('tab', { name: 'Steering' })).toHaveAttribute('aria-selected', 'true');
  await view.getByRole('tab', { name: 'Steering' }).press('Tab');
  await expect(view.getByRole('button', { name: /^Product/ })).toBeFocused();
});

test.describe('settings', () => {
  test.use({ settings: { 'specWorkflow.language': 'de', 'specWorkflow.workflowRoot': '../other/.spec-workflow' } });
  test('uses the chosen language and folder', async ({ editor: { page, view } }) => {
    await expect(view.getByRole('tab', { name: 'Übersicht' })).toBeVisible();
    await expect(view.locator('code')).toHaveText(/[\\/]other$/);
    await view.getByRole('tab', { name: 'Reviews: 3' }).click();
    await expect(view.locator('.elsewhere')).toHaveText(/^Ordner: .*[\\/]other$/);
    await view.getByRole('button', { name: /^Gift cards: design/ }).click();
    await expect(page.getByRole('tab', { name: /design\.md/ })).toBeVisible();
  });
});
