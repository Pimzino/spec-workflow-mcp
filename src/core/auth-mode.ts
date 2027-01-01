import { isLocalhostAddress } from './security-utils.js';

export const AUTH_MODES = ['off', 'password', 'accounts', 'external'] as const;
export type AuthMode = typeof AUTH_MODES[number];

/** With "external", a proxy in front has the login. This program has none then. */
export const hasLogin = (mode: AuthMode): boolean => mode === 'password' || mode === 'accounts';

/** From least to most. Each one may also do what the ones before it may. */
export const ROLES = ['viewer', 'reviewer', 'admin'] as const;
export type Role = typeof ROLES[number];
export const hasRole = (person: { role: Role }, needed: Role): boolean => ROLES.indexOf(person.role) >= ROLES.indexOf(needed);

export interface Person {
  id: string;
  /** What others see. Empty while there is only a password. */
  name: string;
  /** Unique, and the one in the audit log. */
  username: string;
  role: Role;
}

export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 128;
/** Small and large letters are the same when somebody signs in. */
export const USERNAME = /^[A-Za-z0-9._-]{2,30}$/;

export const LOGIN_HELP = 'https://github.com/Pimzino/spec-workflow-mcp/blob/main/docs/LOGIN.md';

/** EX_CONFIG in sysexits.h. Starting again does not help, so start at login does not try it. */
export const REFUSED_EXIT_CODE = 78;

/** The dashboard does not start until somebody decides something. */
export class StartRefused extends Error {}

export interface Reach {
  bindAddress: string;
  allowedHosts: readonly string[];
}

const isEveryAddress = (address: string): boolean => ['0.0.0.0', '::'].includes(address);

/**
 * The address that other computers see. A container always listens on all of its own addresses, so the
 * Compose file says where Docker publishes the port.
 */
export function getPublicAddress(bindAddress: string): string {
  return (isEveryAddress(bindAddress) && process.env.SPEC_WORKFLOW_PUBLISHED_ADDRESS) || bindAddress;
}

/** Without a login of its own, the dashboard only starts when nobody else can reach it, as far as the settings tell. */
export function checkReach(mode: AuthMode, { bindAddress, allowedHosts }: Reach): void {
  if (hasLogin(mode)) return;
  const address = getPublicAddress(bindAddress);
  const isLocal = isLocalhostAddress(address);
  // Only a container has to listen on every address, but not everything that does is one. So the text names both.
  const mayBeContainer = isEveryAddress(bindAddress);
  const closePort = 'open its port only on this computer, as with -p 127.0.0.1:5000:5000, and set SPEC_WORKFLOW_PUBLISHED_ADDRESS=127.0.0.1. The dashboard trusts this and cannot check it. With the current Compose file of this project, DASHBOARD_HOST=127.0.0.1 does both. With --network host, set SPEC_WORKFLOW_BIND_ADDRESS=127.0.0.1 instead';

  if (mode === 'external') {
    const problem = !isLocal ? `it listens on ${address}, so people could go around that login. It must listen on 127.0.0.1${mayBeContainer ? `. In a container, ${closePort}` : ''}`
      : allowedHosts.length === 0 ? 'SPEC_WORKFLOW_ALLOWED_HOSTS is empty. Set it to the public name of the dashboard'
      : allowedHosts.some(host => host.startsWith('.')) ? 'SPEC_WORKFLOW_ALLOWED_HOSTS must have full names. Anybody with the address can open a quick tunnel'
      : undefined;
    if (problem) throw new StartRefused(`The dashboard did not start. With --auth external, another program has the login, but ${problem}.\nHelp: ${LOGIN_HELP}`);
    return;
  }

  const [reason, setting] = !isLocal ? [`It listens on ${address}`, 'SPEC_WORKFLOW_BIND_ADDRESS']
    : allowedHosts.length > 0 ? [`SPEC_WORKFLOW_ALLOWED_HOSTS contains ${allowedHosts.join(', ')}`, 'SPEC_WORKFLOW_ALLOWED_HOSTS']
    : [];
  if (reason) throw new StartRefused(`The dashboard did not start. People on other devices may be able to open it, and it has no login.

Reason: ${reason}

Start it again with one of these. The choice is remembered.

  --auth password   One password. For one person, for example with a tunnel.
  --auth accounts   Each person signs in and has a role. For teams.
  --auth external   You already have a login in front, such as Cloudflare Access.
                    This program then has no login of its own.
${mayBeContainer ? '\nIn a container, set SPEC_WORKFLOW_AUTH to password, accounts or external instead.\n' : ''}
Do you use it only on this computer? Then remove ${setting}.${mayBeContainer && !isLocal ? `\nIn a container, leave it. Instead, ${closePort}.` : ''}
Help: ${LOGIN_HELP}`);
}
