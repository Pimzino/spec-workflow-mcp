import { createServer, isIPv6 } from 'net';
import { isDashboardAt } from '../core/dashboard-session.js';

async function isPortAvailable(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    
    server.listen(port, host, () => {
      server.once('close', () => {
        resolve(true);
      });
      server.close();
    });
    
    server.on('error', () => {
      resolve(false);
    });
  });
}

/**
 * Check if a specific port is available for use on the specified host
 * @param port The port number to check
 * @param host The host/IP address to check (e.g., '127.0.0.1', '0.0.0.0')
 * @returns Promise<boolean> true if port is available, false otherwise
 */
export async function isSpecificPortAvailable(port: number, host: string): Promise<boolean> {
  return isPortAvailable(port, host);
}

/**
 * Validate a port number and check if it's available on the specified host
 * @param port The port number to validate and check
 * @param host The host/IP address to check (e.g., '127.0.0.1', '0.0.0.0')
 * @param skipDashboardCheck Optional flag to skip checking for existing dashboard
 * @returns Promise<void> throws error if invalid or unavailable
 */
export async function validateAndCheckPort(port: number, host: string, skipDashboardCheck: boolean = false): Promise<void> {
  // Validate port range first
  if (port < 1024 || port > 65535) {
    throw new Error(`Port ${port} is out of range. Port must be between 1024 and 65535.`);
  }
  
  // Check if it's our dashboard first (more efficient when dashboard exists)
  if (!skipDashboardCheck) {
    const isDashboard = await isDashboardAt(toDashboardUrl(host, port));
    if (isDashboard) {
      // Let caller handle existing dashboard scenario
      throw new Error(`Port ${port} is already in use on ${host} by an existing dashboard instance.`);
    }
  }
  
  // Only check general port availability if it's not our dashboard
  const available = await isSpecificPortAvailable(port, host);
  if (!available) {
    throw new Error(`Port ${port} is already in use on ${host}. Choose another one with --port, for example --port ${port === 65535 ? port - 1 : port + 1}.`);
  }
}

/** Where to open a link from Accounts.createLink. The code is behind the #, so it is never sent to a server or a proxy. */
export function describeLink({ code, purpose }: { code: string; purpose: string }, url: string, allowedHosts: readonly string[]): string {
  const places = [
    ['On this computer:', url],
    ...allowedHosts.map(host => ['Elsewhere:', `https://${host.startsWith('.') ? `<name>${host}` : host}`])
  ];
  return [
    `Open this link to ${purpose}. It works once, for 30 minutes:`,
    ...places.map(([place, address]) => `  ${place.padEnd(18)} ${address}/setup#${code}`)
  ].join('\n');
}

/** An address that a browser can open. A dashboard on all addresses is reachable as localhost. */
export function toDashboardUrl(bindAddress: string, port: number): string {
  // Other addresses of this computer, such as 127.0.1.1, do not answer on localhost
  if (['localhost', '127.0.0.1', '::1', '0.0.0.0', '::'].includes(bindAddress)) return `http://localhost:${port}`;
  return `http://${isIPv6(bindAddress) ? `[${bindAddress}]` : bindAddress}:${port}`;
}
