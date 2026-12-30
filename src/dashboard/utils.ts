import { createServer } from 'net';

// Dashboard constants
export const DASHBOARD_TEST_MESSAGE = 'MCP Workflow Dashboard Online!';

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
 * Check if an existing dashboard is running on the specified port and host
 * @param port The port number to check
 * @param host The host/IP address to check (e.g., '127.0.0.1', '0.0.0.0')
 * @returns Promise<boolean> true if a dashboard is running on the specified port and host, false otherwise
 */
export async function checkExistingDashboard(port: number, host: string): Promise<boolean> {
  try {
    const response = await fetch(`http://${host}:${port}/api/test`, {
      method: 'GET',
      signal: AbortSignal.timeout(1000) // 1 second timeout
    });
    
    if (response.ok) {
      const data = await response.json() as { message?: string };
      // Check if it's actually our dashboard
      return data.message === DASHBOARD_TEST_MESSAGE;
    }
    return false;
  } catch {
    // Connection failed or timeout - no dashboard running
    return false;
  }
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
    const isDashboard = await checkExistingDashboard(port, host);
    if (isDashboard) {
      // Let caller handle existing dashboard scenario
      throw new Error(`Port ${port} is already in use on ${host} by an existing dashboard instance.`);
    }
  }
  
  // Only check general port availability if it's not our dashboard
  const available = await isSpecificPortAvailable(port, host);
  if (!available) {
    throw new Error(`Port ${port} is already in use on ${host}. Please choose a different port or omit --port to use an ephemeral port.`);
  }
}