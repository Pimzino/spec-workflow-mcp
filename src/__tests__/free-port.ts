import { createServer } from 'node:net';

const RANGE = 250;
let next = Math.floor(Math.random() * RANGE);

/**
 * From a range of its own for each worker, below the ports that systems give away themselves. One of those can go to
 * another test or program, because it is free again until the dashboard listens on it.
 */
export async function freePort(): Promise<number> {
  const first = 20_000 + Number(process.env.TEST_PARALLEL_INDEX ?? process.env.VITEST_POOL_ID ?? 0) * RANGE;
  for (let tries = 0; tries < RANGE; tries++) {
    const port = first + next++ % RANGE;
    const isFree = await new Promise<boolean>((resolve) => {
      const server = createServer().on('error', () => resolve(false)).listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
    });
    if (isFree) return port;
  }
  throw new Error(`No free port from ${first} to ${first + RANGE - 1}`);
}
