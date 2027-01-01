import { isIP } from 'net';
import type { FastifyRequest, FastifyReply } from 'fastify';
import { hasLogin, type AuthMode } from './auth-mode.js';
import { PathUtils } from './path-utils.js';
import { isLocalhostAddress } from './security-utils.js';

/** Comma-separated extra host names the dashboard may be reached on, e.g. behind a reverse proxy. ".example.com" stands for every name below it. */
export const ALLOWED_HOSTS_ENV = 'SPEC_WORKFLOW_ALLOWED_HOSTS';

/** Route parameters that end up as a single file or directory name. */
const PATH_PARAMS = ['name', 'id'] as const;

export function getAllowedHostsFromEnv(value = process.env[ALLOWED_HOSTS_ENV]): string[] {
  return (value ?? '').split(',').map(host => host.trim().toLowerCase()).filter(Boolean);
}

function parseHostname(host: string | undefined): string | null {
  if (!host) return null;
  try {
    const url = new URL(`http://${host}`);
    // Anything besides host[:port] is malformed
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) return null;
    return url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  } catch {
    return null;
  }
}

/** Whether the address in the browser or the agent is this computer. */
export function isLocalHost(host: string | undefined): boolean {
  const hostname = parseHostname(host);
  return hostname !== null && isLocalhostAddress(hostname);
}

function isListedName(hostname: string, names: readonly string[]): boolean {
  return names.some(name => name.startsWith('.') ? hostname.endsWith(name) : hostname === name);
}

/**
 * Only answer to names that cannot be pointed at this machine by somebody else.
 * An attacker controls the DNS of their own domain, but not `localhost` or an IP literal.
 */
export function isAllowedHost(host: string | undefined, extraHosts: readonly string[] = []): boolean {
  const hostname = parseHostname(host);
  if (!hostname) return false;
  return hostname === 'localhost' || isIP(hostname) !== 0 || isListedName(hostname, extraHosts);
}

/** Browsers send Origin on writes and WebSocket upgrades. Other clients may omit it. */
export function isAllowedOrigin(
  origin: string | undefined,
  host: string | undefined,
  allowedOrigins: readonly string[],
  extraHosts: readonly string[] = []
): boolean {
  if (origin === undefined) return true;
  if (allowedOrigins.includes(origin)) return true;
  try {
    const { host: originHost, hostname } = new URL(origin);
    // Behind a reverse proxy, Host is often the internal address or lacks the public port.
    // Names such as ".example.com" do not count here: other people have addresses there too.
    return originHost === new URL(`http://${host}`).host || extraHosts.includes(hostname);
  } catch {
    return false;
  }
}

function reject(reply: FastifyReply, body: { error: string }) {
  return reply.code(403).header('connection', 'close').send(body);
}

/** Headers that proxies and tunnels add. A program on this computer has no reason to send them. */
const PROXY_HEADER = /^(forwarded|x-forwarded-.*|x-real-ip|via|cf-.*|cdn-loop)$/;

/** Not certain: some forwarders leave no trace. See docs/LOGIN.md. */
function looksForwarded({ headers, raw }: FastifyRequest): boolean {
  // nginx before 1.29.7 uses HTTP/1.0
  return raw.httpVersion === '1.0' || Object.keys(headers).some(name => PROXY_HEADER.test(name));
}

interface GuardOptions {
  allowedOrigins: readonly string[];
  allowedHosts: readonly string[];
  /** Can change while the dashboard runs. */
  auth: { mode: AuthMode };
  /** In a container, requests from this computer also come from another address. */
  inContainer: boolean;
}

/** Rejects requests from other sites. Register before every other hook. */
export function createRequestGuard({ allowedOrigins, allowedHosts, auth, inContainer }: GuardOptions) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const { host, origin, upgrade } = request.headers;
    if (upgrade) {
      // Node hands over the socket on a WebSocket upgrade, so nobody else closes it when the answer
      // is an error, and shutdown would hang
      reply.raw.once('finish', () => request.raw.socket.destroySoon());
    }
    if (auth.mode === 'off') {
      const isHere = isLocalHost(host) && (inContainer || isLocalhostAddress(request.ip.replace(/^::ffff:/, '')));
      if (!isHere || looksForwarded(request)) {
        return reject(reply, { error: 'This dashboard has no login, so it only answers on the computer it runs on. To open it from elsewhere, start it with --auth password.' });
      }
    }
    if (!isAllowedHost(host, allowedHosts)) {
      return reject(reply, {
        error: `Host not allowed. Add it to ${ALLOWED_HOSTS_ENV} if you reach the dashboard on this name.`
      });
    }
    if (!isAllowedOrigin(origin, host, allowedOrigins, allowedHosts)) {
      return reject(reply, { error: 'Origin not allowed' });
    }
    if (!hasLogin(auth.mode)) return;
    if (['/mcp', '/register'].includes(request.routeOptions.url ?? '')) {
      // In a network without encryption, others could read the token
      if (!isLocalHost(host) && isIP(parseHostname(host)!) !== 0) {
        return reject(reply, { error: 'Agents connect on localhost or on a name in SPEC_WORKFLOW_ALLOWED_HOSTS, not on an address of your network.' });
      }
    } else if (origin === undefined && (upgrade || !['GET', 'HEAD'].includes(request.method))) {
      return reject(reply, { error: 'Origin is missing' });
    }
  };
}

/** Rejects route parameters that are not a plain file name, for every route that has them. */
export async function validatePathParams(request: FastifyRequest, reply: FastifyReply) {
  const params = (request.params ?? {}) as Record<string, string | undefined>;
  for (const key of PATH_PARAMS) {
    if (params[key] === undefined) continue;
    try {
      PathUtils.validateSimplePathSegment(params[key], key);
    } catch {
      return reply.code(400).send({ error: `Invalid ${key}` });
    }
  }
}
