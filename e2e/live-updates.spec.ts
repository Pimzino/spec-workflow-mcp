import { writeFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { Dashboard } from './helpers/dashboard';

interface Message { type: string; data: any }

test('the address of a live connection decides its project, and each connection counts for the rate limit', async ({}, testInfo) => {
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
    await dashboard.write('shop', 'specs/login/design.md', '# Design');
    await dashboard.start();
    const id = await dashboard.addProject('shop');
    const general = (await open(''))!;
    const ofProject = (await open(`?projectId=${id}`))!;
    general.socket.send(JSON.stringify({ type: 'subscribe', projectId: id }));
    await expect.poll(() => ofProject.messages.some(({ type }) => type === 'initial')).toBe(true);
    await dashboard.write('shop', 'specs/login/tasks.md', '- [ ] 1. First');
    await expect.poll(() => ofProject.messages.some(({ type, data }) => type === 'spec-update' && data.specs[0].phases.tasks.exists)).toBe(true);

    let opened = 2;
    while (opened < 130 && await open(`?projectId=${id}`)) opened++;
    const seen = { general: [...new Set(general.messages.map(({ type }) => type))], opened };
    await writeFile(testInfo.outputPath('seen.json'), JSON.stringify(seen));
    // Adding the project was a request too
    expect(seen).toEqual({ general: ['projects-update'], opened: 119 });
  } finally {
    sockets.forEach((socket) => socket.close());
    await dashboard.dispose();
  }
});
