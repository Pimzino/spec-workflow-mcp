import type { Page } from '@playwright/test';
import { Dashboard } from './helpers/dashboard';
import { expect, test as base } from './helpers/test';
import { WorktreeHarness, type RegisteredProject } from './helpers/worktree-harness';

/** Two git worktrees with an MCP server each, next to the dashboard. */
const test = base.extend<{ worktrees: { a: RegisteredProject; b: RegisteredProject } }>({
  dashboard: async ({}, use) => {
    const dashboard = await Dashboard.create();
    await dashboard.start();
    await use(dashboard);
    await dashboard.dispose();
  },
  worktrees: async ({ dashboard }, use) => {
    const harness = new WorktreeHarness({ serverRoot: process.cwd(), dashboardApiBaseUrl: dashboard.url, specWorkflowHome: dashboard.home });
    try {
      await harness.setup();
      await harness.startMcpServers();
      const projects = await harness.waitForProjects(2, 60_000);
      const find = (name: string) => projects.find(({ projectPath }) => projectPath.endsWith(name))!;
      await use({ a: find('wt-a'), b: find('wt-b') });
    } finally {
      await harness.cleanup();
    }
  },
});
test.setTimeout(120_000);

async function selectProject(page: Page, projectId: string): Promise<void> {
  await page.getByTestId('project-dropdown-toggle').click();
  await page.getByTestId(`project-dropdown-item-${projectId}`).click();
  await expect(page.getByTestId('project-dropdown-menu')).toBeHidden();
}

test('lists the worktrees separately, without the main folder', async ({ page, worktrees: { a, b } }) => {
  await page.goto('/');
  await page.getByTestId('project-dropdown-toggle').click();
  await expect(page.getByTestId('project-dropdown-menu')).toBeVisible();
  await expect(page.getByTestId(`project-dropdown-item-${a.projectId}`)).toBeVisible();
  await expect(page.getByTestId(`project-dropdown-item-${b.projectId}`)).toBeVisible();
  await expect(page.locator('[data-testid^="project-dropdown-item-"]')).toHaveCount(2);
  await expect(page.getByText(/\(\d+\s+instances\)/i)).toHaveCount(0);
  await page.goto('/projects');
  await expect(page.getByText('Connected (1 agent)').filter({ visible: true })).toHaveCount(2);
});

test('shows only the specs of the selected worktree', async ({ page, worktrees: { a, b } }) => {
  await page.goto('/');
  await selectProject(page, a.projectId);
  await page.getByRole('link', { name: 'Specs', exact: true }).click();
  await expect(page.getByTestId('spec-row-spec-a')).toBeVisible();
  await expect(page.getByTestId('spec-row-spec-b')).toHaveCount(0);
  await selectProject(page, b.projectId);
  await expect(page.getByTestId('spec-row-spec-b')).toBeVisible();
  await expect(page.getByTestId('spec-row-spec-a')).toHaveCount(0);
});

test('reads the file under review from the selected worktree', async ({ page, worktrees: { a, b } }) => {
  await page.goto('/');
  for (const [project, own, other] of [[a, 'wt-a', 'wt-b'], [b, 'wt-b', 'wt-a']] as const) {
    await selectProject(page, project.projectId);
    await page.getByRole('link', { name: /^Reviews/ }).click();
    await expect(page.getByTestId(`approval-item-approval-${own}`)).toBeVisible();
    await expect(page.getByTestId(`approval-item-approval-${other}`)).toHaveCount(0);
    await page.getByTestId(`approval-item-approval-${own}`).getByRole('link').click();
    await expect(page.getByText(`export const source = "${own}";`)).toBeVisible();
  }
});
