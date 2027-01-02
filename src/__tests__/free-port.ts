import { createServer } from 'node:net';

const RANGE = 100;
let claimed: Promise<number> | undefined;
let next = 0;

/** Undefined when somebody has the port. The server does not keep the process alive. */
const listen = (port: number) => new Promise<ReturnType<typeof createServer> | undefined>((resolve) => {
  const server = createServer().unref().on('error', () => resolve(undefined)).listen(port, '127.0.0.1', () => resolve(server));
});

/** Listens on the first port of a range until this process ends, so no other test process on this computer takes the same range. */
async function claimRange(): Promise<number> {
  // Below the ports that systems give away themselves
  for (let port = 20_000; port < 32_000; port += RANGE) if (await listen(port)) return port;
  throw new Error('Other test processes use all ranges of ports');
}

/** From a range of this process, because a port is free again until the dashboard listens on it. */
export async function freePort(): Promise<number> {
  const first = await (claimed ??= claimRange());
  for (let tries = 1; tries < RANGE; tries++) {
    const port = first + 1 + next++ % (RANGE - 1);
    const server = await listen(port);
    if (server) return new Promise((resolve) => server.close(() => resolve(port)));
  }
  throw new Error(`No free port from ${first + 1} to ${first + RANGE - 1}`);
}
