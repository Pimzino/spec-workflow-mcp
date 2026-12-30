import { commentOn, expect, test } from './helpers/test';

const notes = 'article[id^="note-"]';

test('approves the oldest review and moves on to the next one', async ({ page, dashboard }) => {
  await page.goto('/reviews');
  await page.getByRole('link', { name: 'Open oldest review' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Product steering document' })).toBeVisible();
  await page.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByText('Approved: Product steering document')).toBeVisible();
  await expect(page.getByText('It picks this up the next time it runs')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Gift cards design' })).toBeVisible();
  expect((await dashboard.approval('shop', 'steering')).status).toBe('approved');
});

test('sends comments on the rendered text with the exact source', async ({ page, dashboard }) => {
  const { id } = await dashboard.approval('shop', 'order-tracking');
  // The address the MCP tools hand out
  await page.goto(`/approvals?id=${id}`);
  await expect(page).toHaveURL(`/reviews/${id}`);
  await commentOn(page, 'within 500 ms', 'On which device?');

  // From bold text into plain text, with the mouse
  const bold = (await page.locator('.doc strong').first().boundingBox())!;
  await page.mouse.move(bold.x + 1, bold.y + bold.height / 2);
  await page.mouse.down();
  await page.mouse.move(bold.x + bold.width + 60, bold.y + bold.height / 2, { steps: 6 });
  await page.mouse.up();
  await page.getByRole('button', { name: /^Comment( ?c)?$/ }).click();
  await page.getByRole('textbox', { name: 'Your comment' }).fill('How do we measure trust?');
  await page.keyboard.press('Control+Enter');
  await expect(page.locator(notes)).toHaveCount(2);

  await page.reload();
  await expect(page.locator(notes)).toHaveCount(2);

  await page.getByRole('button', { name: 'Request changes 2' }).click();
  await page.getByRole('button', { name: 'Send to agent' }).click();
  await expect(page.getByText('Changes requested: Order tracking requirements')).toBeVisible();

  const stored = await dashboard.approval('shop', 'order-tracking');
  const source = await dashboard.read('shop', 'specs/order-tracking/requirements.md');
  expect(stored.status).toBe('needs-revision');
  expect(stored.response).toContain('Feedback Summary (2 comments)');
  expect(stored.comments).toHaveLength(2);
  for (const { selectedText, startOffset, endOffset } of stored.comments!) expect(source.slice(startOffset, endOffset)).toBe(selectedText);
  expect(stored.comments!.some(({ selectedText }) => selectedText!.includes('**'))).toBe(true);

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator(notes)).toHaveCount(2);
  expect((await dashboard.approval('shop', 'order-tracking')).status).toBe('pending');
});

test('works with the keyboard alone', async ({ page, dashboard }) => {
  const { id } = await dashboard.approval('shop', 'order-tracking');
  await page.goto(`/reviews/${id}`);
  await page.locator('.doc h1').waitFor();
  for (const key of ['j', 'j', 'j', 'c']) await page.keyboard.press(key);
  await page.keyboard.type('Name the audience');
  await page.keyboard.press('Control+Enter');
  await expect(page.locator(notes)).toHaveCount(1);

  await page.keyboard.press('a');
  const dialog = page.getByRole('dialog', { name: 'Unsent comments: 1' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect((await dashboard.approval('shop', 'order-tracking')).status).toBe('pending');

  await page.keyboard.press('x');
  const reject = page.getByRole('dialog').getByRole('button', { name: 'Reject' });
  await expect(reject).toBeDisabled();
  await page.keyboard.type('Out of scope');
  // This script is faster than anybody can read. Nothing can be decided until the document has been on screen for a moment.
  await expect(reject).toBeEnabled();
  await reject.press('Enter');
  await expect(page.getByText('Rejected: Order tracking requirements')).toBeVisible();
  expect(await dashboard.approval('shop', 'order-tracking')).toMatchObject({ status: 'rejected', response: 'Out of scope' });
});

test('edits and deletes a comment', async ({ page, dashboard }) => {
  await page.goto(`/reviews/${(await dashboard.approval('shop', 'order-tracking')).id}`);
  await commentOn(page, 'explain how to fix it', 'Too vague');
  const note = page.locator(notes);
  await note.hover();
  await note.getByRole('button', { name: 'Edit comment' }).click();
  await note.getByRole('textbox').fill('Show one example');
  await note.getByRole('button', { name: 'Save' }).click();
  await expect(note).toContainText('Show one example');
  await note.getByRole('button', { name: 'Delete comment' }).click();
  await expect(note).toHaveCount(0);
  await expect(page.locator('mark')).toHaveCount(0);
});

test('compares versions', async ({ page, dashboard }) => {
  const approval = await dashboard.approval('shop', 'order-tracking');
  const now = await dashboard.read('shop', 'specs/order-tracking/requirements.md');
  const dir = 'approvals/order-tracking/.snapshots/requirements.md';
  const snapshot = { id: 's1', approvalId: approval.id, approvalTitle: approval.title, version: 1, timestamp: new Date().toISOString(), trigger: 'initial', status: 'pending', content: now.replace('within 500 ms', 'quickly') };
  await dashboard.write('shop', `${dir}/snapshot-001.json`, JSON.stringify(snapshot));
  await dashboard.write('shop', `${dir}/metadata.json`, JSON.stringify({ filePath: '.spec-workflow/specs/order-tracking/requirements.md', currentVersion: 1, snapshots: [{ ...snapshot, content: undefined, filename: 'snapshot-001.json' }] }));

  await page.goto(`/reviews/${approval.id}`);
  await page.getByRole('button', { name: 'Show changes' }).click();
  await expect(page.getByText('1 line added')).toBeVisible();
  await expect(page.getByText('quickly', { exact: true })).toBeVisible();
  await page.getByText('Unified', { exact: true }).click();
  await expect(page.getByText('quickly', { exact: true })).toBeVisible();
});

test('shows source code as source, not as markdown', async ({ page, dashboard }) => {
  await dashboard.write('shop', '../src/a.ts', 'export const total = a * b * c;\n');
  const id = 'approval_1700000000001_code';
  await dashboard.write('shop', `approvals/code/${id}.json`, JSON.stringify({ id, title: 'Code', filePath: 'src/a.ts', type: 'document', status: 'pending', createdAt: new Date().toISOString(), category: 'spec', categoryName: 'code' }));
  await page.goto(`/reviews/${id}`);
  await expect(page.getByText('export const total = a * b * c;')).toBeVisible();
});

test.describe('a review that is not here', () => {
  // Asking for it is answered with 404, which the browser logs
  test.use({ allowErrors: [/404/] });

  test('says that a review is gone', async ({ page }) => {
    await page.goto('/reviews/approval_1_nothing');
    await expect(page.getByRole('heading', { name: 'This review does not exist' })).toBeVisible();
  });

  test('finds a review in another project', async ({ page, dashboard }) => {
    await dashboard.write('other', 'specs/refunds/requirements.md', '# Refunds\n');
    const id = await dashboard.requestApproval('other', { spec: 'refunds', doc: 'requirements', title: 'Refunds requirements', hoursAgo: 2 });
    await dashboard.addProject('other');
    await page.goto(`/approvals?id=${id}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Refunds requirements' })).toBeVisible();
    await expect(page.getByTestId('project-dropdown-toggle')).toContainText('other');
  });
});

test('shows Markdown that only looks like HTML or code', async ({ page, dashboard }) => {
  const lines = ['Answers in <5% of {total} calls', 'Returns Map<string, T> and Promise<T>', 'Before <!-- a note --> after', 'One <b>never closed'];
  await dashboard.write('shop', 'specs/odd-text/design.md', `# Odd text\n\n${lines.join('\n\n')}\n\n| Limit | Type |\n|---|---|\n| <5% | {x} |\n\nThe **end**\n`);
  const id = await dashboard.requestApproval('shop', { spec: 'odd-text', doc: 'design', title: 'Odd text', hoursAgo: 1 });
  await page.goto(`/reviews/${id}`);
  for (const line of lines) await expect(page.locator('.doc').getByText(line, { exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: '<5%' })).toBeVisible();
  await expect(page.locator('.doc strong')).toHaveText('end');
});
