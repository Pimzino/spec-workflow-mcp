import { expect, test } from './vscode';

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

test('approves a review in the side bar and takes it back', async ({ editor: { page, view }, workspace }) => {
  await view.getByRole('tab', { name: 'Reviews: 3' }).click();
  await view.getByRole('button', { name: 'Approve: Order tracking: requirements' }).click();
  // Nobody has read it here, so it asks
  const dialog = page.locator('.monaco-dialog-box');
  await expect(dialog).toContainText('You have not opened the current version here');
  await expect(dialog.getByRole('button', { name: 'Open review' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Approve' }).click();
  await expect(view.getByRole('tab', { name: 'Reviews: 2' })).toBeVisible();
  expect(await workspace.stored('order-tracking', 'approval_1_order')).toMatchObject({ status: 'approved', response: 'Approved in VS Code' });
  const message = page.locator('.notification-list-item').filter({ hasText: 'Approved: Order tracking: requirements' });
  await message.getByRole('button', { name: 'Undo' }).click();
  await expect(view.getByRole('tab', { name: 'Reviews: 3' })).toBeVisible();
  expect(await workspace.stored('order-tracking', 'approval_1_order')).toMatchObject({ status: 'pending' });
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
  await expect(page.locator('.notification-list-item')).toContainText('The document has changed');
  expect((await workspace.stored('gift-cards', 'approval_2_gift')).status).toBe('pending');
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
  await expect(view.getByText('Comments: 1')).toBeVisible();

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
  await expect(view.getByText('Comments: 1').first()).toBeVisible();
  await view.getByRole('button', { name: /^Gift cards: design/ }).first().click();
  await page.locator('.comment-range-glyph.comment-thread').first().click();
  const widget = page.locator('.review-widget');
  await expect(widget).toContainText('From an older version');
  await widget.locator('.review-comment').hover();
  await widget.getByRole('button', { name: 'Edit Comment' }).click();
  await expect(page.locator('.review-widget .monaco-editor.focused')).toBeVisible();
  await page.keyboard.press('Control+a');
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
  await view.getByRole('button', { name: 'Reject' }).click();
  const input = page.locator('.quick-input-widget .quick-input-box input').first();
  await input.press('Enter');
  await expect(page.locator('.quick-input-widget')).toContainText('Write a text for the agent.');
  await input.fill('The scope changed');
  await input.press('Enter');
  await expect(view.getByRole('tab', { name: 'Reviews: 1' })).toBeVisible();
  for (const [group, id] of [['gift-cards', 'approval_2_gift'], ['order-tracking', 'approval_1_order']] as const) {
    expect(await workspace.stored(group, id)).toMatchObject({ status: 'rejected', response: 'The scope changed' });
  }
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
  const link = '[click](command:workbench.action.closeWindow)';
  await workspace.review('approval_9_evil', 'gift-cards', 'specs/gift-cards/requirements.md', evil, 100, { comments: [{ id: 'c', type: 'general', comment: `${evil} ${link}`, timestamp: '2026-01-01T00:00:00Z' }] });
  await workspace.write('specs/evil/tasks.md', `# Tasks\n\n- [ ] 1. ${evil}\n  - ${evil}\n`);
  await expect(view.getByText(evil).first()).toBeVisible();
  await view.getByRole('tab', { name: 'Tasks' }).click();
  await view.getByRole('combobox', { name: 'Spec' }).selectOption('evil');
  await view.getByRole('button', { name: /onerror/ }).click();
  await expect(view.locator('dl.details')).toContainText('<script>');
  await view.getByRole('tab', { name: 'Reviews: 4' }).click();
  await view.getByRole('listitem').first().getByRole('button', { name: /^<img/ }).click();
  await page.locator('.comment-range-glyph.comment-thread').first().click();
  await expect(page.locator('.review-widget')).toContainText('[click](command:');
  expect(await page.locator('.review-widget a[data-href*="command:"], .review-widget img').count()).toBe(0);
  expect(await view.locator('body').getAttribute('data-hacked')).toBeNull();
  expect(await view.locator('img').count()).toBe(0);
  expect(problems).toEqual([]);
});

test('shows review texts as plain text in messages and dialogs', async ({ editor: { page, view }, workspace }) => {
  const title = '[Read this first](command:workbench.action.toggleZenMode) [or this](https://example.com/)';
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
    await view.getByRole('button', { name: /^Gift cards: design/ }).click();
    await expect(page.getByRole('tab', { name: /design\.md/ })).toBeVisible();
  });
});
