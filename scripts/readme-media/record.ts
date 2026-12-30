// Usage: npm run build && npm run record:media [name ...]
// Makes the pictures and GIFs in docs/images from demo projects. docs/DEVELOPMENT.md says what it needs.
import { mkdirSync, statSync } from 'node:fs';
import { utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, type Page } from '@playwright/test';
import type { Dashboard } from '../../e2e/helpers/dashboard';
import { Camera } from './camera';
import { ADDRESS_TASKS, logFile, startDemo, tasksFile } from './demo';

const OUT = join(import.meta.dirname, '../../docs/images');
const GIF_SIZE = { width: 1120, height: 720 };
// Leaves room for the messages below the tasks
const TASKS_SIZE = { width: 1120, height: 840 };
const PICTURE_SIZE = { width: 1280, height: 840 };

/** Waits until nothing on the page moves any more. */
async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.evaluate(() => document.fonts.ready);
  let last = '';
  for (let same = 0; same < 4; ) {
    const now = (await page.screenshot()).toString('base64');
    same = now === last ? same + 1 : 0;
    last = now;
    await page.waitForTimeout(150);
  }
}

const review = async (camera: Camera) => {
  const { page } = camera;
  await camera.hold(0.8);
  await camera.select('expires after 12 months');
  await camera.click(page.getByRole('button', { name: /^Comment( ?c)?$/ }), page.getByRole('textbox', { name: 'Your comment' }));
  await camera.type('Please make it 24 months.');
  await camera.click(page.getByRole('button', { name: 'Add comment' }), page.locator('article[id^="note-"]'));
  await camera.hold(0.8);
  await camera.click(page.getByRole('button', { name: 'Request changes 1' }), page.getByRole('button', { name: 'Send to agent' }));
  await camera.hold(0.7);
  await camera.click(page.getByRole('button', { name: 'Send to agent' }), page.getByRole('heading', { level: 1, name: 'Order tracking: design' }));
  await camera.until(page.locator('.doc svg[role=img]'));
  // The dashboard accepts a decision only after the document has been on screen for 0.8 s
  await camera.hold(2.2);
  await camera.click(page.getByRole('button', { name: 'Approve', exact: true }), page.getByText('Approved: Order tracking: design'));
  await camera.hold(2);
};

const tasks = async (camera: Camera, demo: Dashboard) => {
  const { page } = camera;
  await camera.hold(0.8);
  await camera.click(page.getByRole('tab', { name: /^Tasks/ }), page.getByText('Phase 1: Foundation'));
  await camera.moveTo({ x: 560, y: 640 });
  await camera.hold(0.8);
  // What an agent does: it logs a task, ticks it off and starts the next one
  const summaries = ['The form checks postal codes for each country', 'Saved addresses appear at checkout', 'Customers can choose a default address'];
  for (let i = 2; i < ADDRESS_TASKS.length; i++) {
    const now = await camera.now();
    const { name, content } = logFile(i + 1, summaries[i - 2]!, [164, 71, 118][i - 2]!, [22, 9, 4][i - 2]!, now, `src/saved-addresses/step-${i + 1}.ts`);
    await demo.write('acme-shop', `specs/saved-addresses/Implementation Logs/${name}`, content);
    await demo.write('acme-shop', 'specs/saved-addresses/tasks.md', tasksFile('Saved addresses', ADDRESS_TASKS, `${'x'.repeat(i + 1)}-`.padEnd(ADDRESS_TASKS.length)));
    await utimes(demo.path('acme-shop', 'specs', 'saved-addresses', 'tasks.md'), now / 1000, now / 1000);
    await camera.until(page.getByText(`${i + 1} of ${ADDRESS_TASKS.length} done`));
    await camera.hold(1.9);
  }
  await camera.click(page.getByRole('tab', { name: 'Logs' }), page.getByText(summaries[2]!));
  await camera.hold(2.2);
};

const search = async (camera: Camera) => {
  const { page } = camera;
  await camera.hold(1);
  const field = page.getByRole('combobox', { name: 'Search' });
  await camera.press('Control+k', 'Ctrl K', field);
  await camera.hold(0.4);
  await camera.type('order design');
  await camera.hold(1.2);
  await camera.press('Enter', 'Enter', page.locator('.doc svg[role=img]'));
  await camera.hold(1.8);
  await camera.press('Control+k', 'Ctrl K', field);
  await camera.type('failed');
  await camera.hold(1);
  await camera.press('Enter', 'Enter', page.getByRole('button', { name: 'Copy prompt' }));
  await camera.hold(2.2);
};

const gifs = {
  review: { open: '/reviews', ready: (page: Page) => page.getByRole('link', { name: 'Gift cards: requirements' }).click(), play: review },
  tasks: { open: '/specs/saved-addresses/overview', size: TASKS_SIZE, play: tasks },
  search: { open: '/', play: search },
} as { [name: string]: { open: string; size?: typeof GIF_SIZE; ready?: (page: Page) => Promise<void>; play: (camera: Camera, demo: Dashboard) => Promise<void> } };

const pictures: { [name: string]: (page: Page) => Promise<void> } = {
  overview: (page) => page.goto('/').then(),
  'review-design': async (page) => {
    await page.goto('/reviews');
    await page.getByRole('link', { name: 'Order tracking: design' }).click();
    await page.locator('.doc svg[role=img]').waitFor();
  },
  'task-list': (page) => page.goto('/specs/product-search/tasks').then(),
  editor: async (page) => {
    await page.goto('/specs/order-tracking/design');
    await page.getByRole('button', { name: 'Edit' }).click();
  },
};

const wanted = process.argv.slice(2);
const isWanted = (name: string) => wanted.length === 0 || wanted.includes(name);
const report = (file: string, note: string) => console.log(`${file}: ${(statSync(join(OUT, file)).size / 1024).toFixed(0)} KB, ${note}`);

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const look = { locale: 'en-GB', timezoneId: 'Europe/London', reducedMotion: 'reduce' } as const;
try {
  for (const [name, { open, size = GIF_SIZE, ready, play }] of Object.entries(gifs)) {
    if (!isWanted(name)) continue;
    // Every GIF starts with fresh projects
    const demo = await startDemo();
    try {
      const context = await browser.newContext({ ...look, baseURL: demo.url, viewport: size, deviceScaleFactor: 1.5, colorScheme: 'dark' });
      const page = await context.newPage();
      await page.clock.install({ time: Date.now() });
      await page.goto(open);
      await ready?.(page);
      await settle(page);
      const camera = await Camera.start(page, join(demo.root, 'frames'), { x: 900, y: 640 });
      await play(camera, demo);
      camera.save(join(OUT, `${name}.gif`));
      report(`${name}.gif`, `${camera.seconds} s`);
      await context.close();
    } finally {
      await demo.dispose();
    }
  }
  if (Object.keys(pictures).some(isWanted)) {
    const demo = await startDemo();
    try {
      for (const colorScheme of ['light', 'dark'] as const) {
        const context = await browser.newContext({ ...look, baseURL: demo.url, viewport: PICTURE_SIZE, deviceScaleFactor: 2, colorScheme });
        for (const [name, open] of Object.entries(pictures)) {
          if (!isWanted(name)) continue;
          const page = await context.newPage();
          await open(page);
          await settle(page);
          await page.screenshot({ path: join(OUT, `${name}-${colorScheme}.png`) });
          report(`${name}-${colorScheme}.png`, `${PICTURE_SIZE.width * 2} x ${PICTURE_SIZE.height * 2}`);
          await page.close();
        }
        await context.close();
      }
    } finally {
      await demo.dispose();
    }
  }
} finally {
  await browser.close();
}
