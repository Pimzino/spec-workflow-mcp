import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'fs';
import http from 'http';
import { join } from 'path';
import { DashboardHarness } from './dashboard-harness.js';

const SVG = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect width="10" height="10"/></svg>';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
let dashboard: DashboardHarness;
let specs: string;

const get = (path: string) => dashboard.send('GET', `${specs}/${path}`);

// fetch() resolves dot segments before sending, so this uses http to see what the server does with them
function getRaw(path: string): Promise<number> {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: dashboard.port, path: `${specs}/${path}` }, response => {
      response.resume();
      resolve(response.statusCode ?? 0);
    }).on('error', reject);
  });
}

beforeAll(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  dashboard = await DashboardHarness.start();
  specs = `${dashboard.base}/specs`;
  await dashboard.write('specs/demo/design.md', '![Architecture](./assets/architecture.svg)');
  await dashboard.write('specs/demo/assets/architecture.svg', SVG);
  await dashboard.write('specs/demo/assets/my diagram.PNG', PNG);
  await dashboard.write('specs/demo/assets/folder.png/file', '');
  await dashboard.write('archive/specs/old/assets/old.webp', PNG);
  await dashboard.write('specs/other/secret.png', PNG);
  await fs.writeFile(join(dashboard.root, 'outside.png'), PNG);
});

afterAll(async () => {
  await dashboard.stop();
  vi.restoreAllMocks();
});

describe('spec images', () => {
  it('are served without a chance to run scripts', async () => {
    const reply = await get('demo/assets/assets/architecture.svg');
    expect([reply.status, reply.body]).toEqual([200, SVG]);
    expect(reply.headers.get('content-type')).toBe('image/svg+xml');
    expect(reply.headers.get('x-content-type-options')).toBe('nosniff');
    const policy = reply.headers.get('content-security-policy');
    expect(policy).toContain("default-src 'none'");
    expect(policy).toMatch(/sandbox$/);
  });

  it('may have spaces and capitals in their name, and may be archived', async () => {
    const reply = await get('demo/assets/assets/my%20diagram.PNG');
    expect([reply.status, reply.headers.get('content-type')]).toEqual([200, 'image/png']);
    expect((await get('demo/assets/assets%5Cmy%20diagram.PNG')).status).toBe(200);
    expect((await get('old/assets/assets/old.webp?archived=true')).headers.get('content-type')).toBe('image/webp');
    expect((await get('old/assets/assets/old.webp')).status).toBe(404);
  });

  it('are the only files that are served', async () => {
    expect((await get('demo/assets/design.md')).status).toBe(415);
    for (const path of ['assets/none.svg', 'assets/folder.png']) {
      expect(await get(`demo/assets/${path}`), path).toMatchObject({ status: 404, body: { error: 'Asset not found' } });
    }
  });

  it.each([
    'demo/assets/..%2Fother%2Fsecret.png', 'demo/assets/assets/../../../other/secret.png', 'demo/assets/..%5Cother%5Csecret.png',
    'demo/assets/%2Fetc%2Fx.png', 'demo/assets/C:%5Cx.png', 'demo/assets/x%00.png', '%2E%2E/assets/x.png', 'demo/assets/'
  ])('are not served from elsewhere: %s', async path => {
    expect(await getRaw(path)).toBeGreaterThanOrEqual(400);
  });

  it.skipIf(process.platform === 'win32')('are not served through links that leave the spec', async () => {
    await fs.symlink(join(dashboard.root, 'outside.png'), dashboard.workflowPath('specs/demo/assets/link.png'));
    await fs.symlink(dashboard.workflowPath('specs/other'), dashboard.workflowPath('specs/demo/linked'));
    await fs.symlink(dashboard.root, dashboard.workflowPath('specs/linked-spec'));
    for (const path of ['demo/assets/assets/link.png', 'demo/assets/linked/secret.png', 'linked-spec/assets/outside.png']) {
      expect((await get(path)).status, path).toBe(404);
    }
  });
});
