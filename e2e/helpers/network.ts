import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { createServer, connect, type AddressInfo, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { createServer as createTlsServer, type TLSSocket } from 'node:tls';

/**
 * Real names with real HTTPS, all on this computer. A proxy for the browser and the dashboard leads every name to a
 * local port. So the provider and the dashboard run with their public addresses, and nothing leaves this computer.
 */
export class Network {
  private readonly ports = new Map<string, number>();
  private readonly sockets = new Set<Socket>();

  private constructor(private readonly folder: string, private readonly servers: Server[], readonly proxy: string) {}

  static async create(names: string[]): Promise<Network> {
    const folder = await realpath(await mkdtemp(join(tmpdir(), 'specwf-net-')));
    const [key, cert] = [join(folder, 'key.pem'), join(folder, 'cert.pem')];
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-keyout', key, '-out', cert, '-subj', '/CN=Spec Workflow tests', '-addext', `subjectAltName=${names.map((name) => `DNS:${name}`).join(',')}`], { stdio: 'pipe' });
    let network: Network;
    const keep = (socket: Socket) => {
      network.sockets.add(socket);
      socket.on('error', () => socket.destroy()).on('close', () => network.sockets.delete(socket));
      return socket;
    };
    const connectBoth = (a: Socket, b: Socket) => {
      keep(a).pipe(keep(b)).pipe(a);
      // A browser would wait for ever on a connection that leads nowhere
      for (const [one, other] of [[a, b], [b, a]] as const) one.on('close', () => other.destroy());
    };
    // HTTPS ends here, as in a proxy or a tunnel
    const secure = createTlsServer({ key: readFileSync(key), cert: readFileSync(cert) }, (socket: TLSSocket) => {
      const port = network.ports.get(String(socket.servername));
      if (port) connectBoth(socket, connect(port, '127.0.0.1'));
      else keep(socket).destroy();
    });
    secure.on('tlsClientError', () => undefined);
    const proxy = createServer((socket) => {
      keep(socket).once('data', (head) => {
        const name = /^CONNECT ([^:\s]+):443 /.exec(head.toString())?.[1];
        if (!name || !network.ports.has(name)) return socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
        socket.write('HTTP/1.1 200 OK\r\n\r\n');
        connectBoth(socket, connect((secure.address() as { port: number }).port, '127.0.0.1'));
      });
    });
    for (const server of [secure, proxy]) await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    network = new Network(folder, [secure, proxy], `http://127.0.0.1:${(proxy.address() as { port: number }).port}`);
    return network;
  }

  /** Where a name leads. Without a port, nobody answers there. */
  route(name: string, port?: number): void {
    if (port === undefined) this.ports.delete(name);
    else this.ports.set(name, port);
    for (const socket of this.sockets) if (port === undefined) socket.destroy();
  }

  /** For the dashboard. These are settings of Node.js, which companies with a proxy or a certificate of their own use too. */
  get env(): Record<string, string> {
    return { HTTPS_PROXY: this.proxy, NODE_USE_ENV_PROXY: '1', NODE_EXTRA_CA_CERTS: join(this.folder, 'cert.pem') };
  }

  async close(): Promise<void> {
    for (const socket of this.sockets) socket.destroy();
    await Promise.all(this.servers.map((server) => new Promise((resolve) => server.close(resolve))));
    await rm(this.folder, { recursive: true });
  }
}

/** Another port of this computer that leads to `port`. It keeps the answer to `request`, such as `POST /api/example`, until `release`. Without the dashboard, no answer comes. */
export async function holdAnswer(port: number, request: string): Promise<{ port: number; release: () => void; close: () => void }> {
  const sockets: Socket[] = [];
  let release: () => void = () => assert.fail(`Nobody sent ${request}`);
  const server = createServer((browser) => {
    const dashboard = connect(port, '127.0.0.1');
    for (const socket of [browser, dashboard]) sockets.push(socket.on('error', () => socket.destroy()));
    browser.on('data', (data) => {
      if (!data.toString().startsWith(`${request} `)) return;
      dashboard.unpipe(browser);
      // Read all the same, or nobody hears that the dashboard has gone
      const held = dashboard.pipe(new PassThrough());
      release = () => held.pipe(browser);
    });
    browser.pipe(dashboard).pipe(browser);
    dashboard.on('close', () => browser.destroy());
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    port: (server.address() as AddressInfo).port,
    release: () => release(),
    close: () => {
      server.close();
      for (const socket of sockets) socket.destroy();
    },
  };
}
