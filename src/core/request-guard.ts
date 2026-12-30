import { isIP } from 'net';
import { FastifyRequest, FastifyReply } from 'fastify';
import { PathUtils } from './path-utils.js';

/** Comma-separated extra host names the dashboard may be reached on, e.g. behind a reverse proxy. */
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

/**
 * Only answer to names that cannot be pointed at this machine by somebody else.
 * An attacker controls the DNS of their own domain, but not `localhost` or an IP literal.
 */
export function isAllowedHost(host: string | undefined, extraHosts: readonly string[] = []): boolean {
  const hostname = parseHostname(host);
  if (!hostname) return false;
  return hostname === 'localhost' || isIP(hostname) !== 0 || extraHosts.includes(hostname);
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
    // Behind a reverse proxy, Host is often the internal address or lacks the public port
    return originHost === new URL(`http://${host}`).host || extraHosts.includes(hostname);
  } catch {
    return false;
  }
}

function reject(reply: FastifyReply, body: { error: string }) {
  return reply.code(403).header('connection', 'close').send(body);
}

/** Rejects requests from other sites. Register before every other hook. */
export function createRequestGuard(allowedOrigins: readonly string[], allowedHosts: readonly string[]) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const { host, origin, upgrade } = request.headers;
    if (upgrade) {
      // Node hands over the socket on a WebSocket upgrade, so nobody else closes it when the answer
      // is an error, and shutdown would hang
      reply.raw.once('finish', () => request.raw.socket.destroySoon());
    }
    if (!isAllowedHost(host, allowedHosts)) {
      return reject(reply, {
        error: `Host not allowed. Add it to ${ALLOWED_HOSTS_ENV} if you reach the dashboard on this name.`
      });
    }
    if (!isAllowedOrigin(origin, host, allowedOrigins, allowedHosts)) {
      return reject(reply, { error: 'Origin not allowed' });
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
