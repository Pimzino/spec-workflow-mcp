import { createServer } from 'node:net';

const RANGE = 250;
let next = Math.floor(Math.random() * RANGE);

/**
 * From a range of its own for each worker, below the ports that systems give away themselves. One of those can go to
 * another test or program, because it is free again until the dashboard listens on it.
 */
export async function freePort(): Promise<number> {
  const worker = Number(process.env.TEST_PARALLEL_INDEX ?? process.env.VITEST_POOL_ID ?? 0);
  for (;;) {
    const port = 20_000 + worker * RANGE + next++ % RANGE;
    const isFree = await new Promise<boolean>((resolve) => {
      const server = createServer().on('error', () => resolve(false)).listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
    });
    if (isFree) return port;
  }
}
