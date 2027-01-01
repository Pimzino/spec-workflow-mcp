import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { Dashboard } from './helpers/dashboard';

interface Message { type: string; projectId?: string; data: any }

test('each page gets the project in its address', async ({}, testInfo) => {
  const dashboard = await Dashboard.create({ SPEC_WORKFLOW_RATE_LIMIT_ENABLED: 'true' });
  const sockets: WebSocket[] = [];
  const open = (query: string) => new Promise<{ socket: WebSocket; messages: Message[] } | null>((resolve) => {
    const messages: Message[] = [];
    const socket = new WebSocket(`${dashboard.url.replace('http', 'ws')}/ws${query}`);
    sockets.push(socket);
    socket.onmessage = ({ data }) => messages.push(JSON.parse(data as string) as Message);
    socket.onopen = () => resolve({ socket, messages });
    socket.onerror = () => resolve(null);
  });
  try {
    for (const name of ['shop', 'blog']) await dashboard.write(name, `specs/${name}-login/design.md`, '# Design');
    await mkdir(join(dashboard.root, 'third'));
    await dashboard.start();
    const ids = { shop: await dashboard.addProject('shop'), blog: await dashboard.addProject('blog'), third: await dashboard.addProject('third') };
    const general = (await open(''))!;
    const pages = await Promise.all((['shop', 'blog', 'shop', 'blog'] as const).map(async (name) => ({ name, ...(await open(`?projectId=${ids[name]}`))! })));
    const specsOf = ({ messages }: { messages: Message[] }) => [...new Set(messages.filter(({ type }) => type === 'initial').flatMap(({ projectId, data }) => data.specs.map((spec: any) => `${projectId} ${spec.name}`)))];
    const everyPageHasItsOwn = async () => {
      for (const page of pages) await expect.poll(() => specsOf(page)).toEqual([`${ids[page.name]} ${page.name}-login`]);
    };
    general.socket.send(JSON.stringify({ type: 'subscribe', projectId: ids.shop }));
    await everyPageHasItsOwn();
    // Removing a project sends the state to all pages again
    for (const { messages } of pages) messages.length = 0;
    await fetch(`${dashboard.url}/api/projects/${ids.third}`, { method: 'DELETE' });
    await everyPageHasItsOwn();

    const closed = new Promise<number>((resolve) => { pages[0]!.socket.onclose = ({ code }) => resolve(code); });
    pages[0]!.socket.send('x'.repeat(2000));
    const code = await Promise.race([closed, new Promise((resolve) => setTimeout(resolve, 3000, 'open'))]);

    // So far 3 projects were added, 1 was removed and 5 pages were opened
    let requests = 9;
    while (requests < 130 && await open(`?projectId=${ids.shop}`)) requests++;
    const seen = { general: [...new Set(general.messages.map(({ type }) => type))], code, requests };
    await writeFile(testInfo.outputPath('seen.json'), JSON.stringify(seen));
    expect(seen).toEqual({ general: ['projects-update'], code: 1009, requests: 120 });
  } finally {
    sockets.forEach((socket) => socket.close());
    await dashboard.dispose();
  }
});
