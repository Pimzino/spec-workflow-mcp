/**
 * Security utilities for rate limiting and audit logging
 * Implements security best practices for MCP servers
 */

import type { FastifyCorsOptions } from '@fastify/cors';
import type { FastifyRequest, FastifyReply } from 'fastify';
import { existsSync } from 'fs';
import { appendFile, mkdir, readdir, rename, rm, stat } from 'fs/promises';
import { isIP } from 'net';
import { basename, dirname, extname, join } from 'path';
import type { SecurityConfig } from '../types.js';
import type { Person } from './auth-mode.js';
import { hasCode } from './errors.js';
import { getGlobalDir } from './global-dir.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** Who asks. Null for somebody who is not signed in. access.ts finds out. */
    person: Person & { token?: string; isPaused?: true } | null;
    /** What a change was about, for the audit log. Never a password or a code. */
    about?: string;
  }
}

// Default port for the dashboard
export const DEFAULT_DASHBOARD_PORT = 5000;

// Default security configuration (secure by default)
// Note: allowedOrigins should be dynamically generated based on the actual port
export const DEFAULT_SECURITY_CONFIG: SecurityConfig = {
  rateLimitEnabled: true,
  rateLimitPerMinute: 120, // 120 requests per minute per client
  auditLogEnabled: true,
  auditLogRetentionDays: 30,
  corsEnabled: true,
  allowedOrigins: [`http://localhost:${DEFAULT_DASHBOARD_PORT}`, `http://127.0.0.1:${DEFAULT_DASHBOARD_PORT}`]
};

// Default Vite dev server port (used when running frontend in dev mode)
export const VITE_DEV_PORT = 5173;

/**
 * Generate allowed origins for CORS based on the actual port
 * @param port - The port the dashboard is running on
 * @returns Array of allowed origin URLs
 */
export function generateAllowedOrigins(port: number): string[] {
  const origins = [`http://localhost:${port}`, `http://127.0.0.1:${port}`];

  // Opt-in only: 5173 is the default port of every Vite project, not just this one
  if (process.env.NODE_ENV === 'development') {
    origins.push(`http://localhost:${VITE_DEV_PORT}`, `http://127.0.0.1:${VITE_DEV_PORT}`);
  }

  return origins;
}

/**
 * Check if an IP address is localhost
 * @param address - IP address or hostname to check
 * @returns true if the address is localhost (127.x.x.x, localhost, or ::1)
 */
export function isLocalhostAddress(address: string): boolean {
  return address === 'localhost' ||
         address === '::1' || // IPv6 localhost
         (isIP(address) === 4 && address.startsWith('127.')); // Any 127.x.x.x address (includes 127.0.0.1)
}

/**
 * Get security configuration with secure defaults
 * Note: checkReach in auth-mode.ts decides which addresses the dashboard may listen on
 * @param userConfig - Optional user-provided security configuration overrides
 * @param port - The port the dashboard is running on (used to generate dynamic allowedOrigins)
 */
export function getSecurityConfig(userConfig?: Partial<SecurityConfig>, port?: number): SecurityConfig {
  const actualPort = port || DEFAULT_DASHBOARD_PORT;

  // Generate dynamic allowedOrigins based on the actual port if not explicitly provided
  const dynamicAllowedOrigins = generateAllowedOrigins(actualPort);

  const config = {
    ...DEFAULT_SECURITY_CONFIG,
    allowedOrigins: dynamicAllowedOrigins,
    ...userConfig
  };

  return config;
}

/**
 * Rate limiting implementation
 */
export class RateLimiter {
  private requests: Map<string, number[]> = new Map();
  private config: SecurityConfig;
  private cleanupTimer: NodeJS.Timeout;

  constructor(config: SecurityConfig) {
    this.config = config;

    // Clean up old entries every minute
    this.cleanupTimer = setInterval(() => this.cleanup(), 60000).unref();
  }

  public stop(): void {
    clearInterval(this.cleanupTimer);
  }

  /**
   * Check if request should be rate limited
   */
  public checkLimit(clientId: string): { allowed: boolean; retryAfter?: number } {
    if (!this.config.rateLimitEnabled) {
      return { allowed: true };
    }

    const now = Date.now();
    const windowMs = 60000; // 1 minute window
    const maxRequests = this.config.rateLimitPerMinute;

    // Get client request history
    const requests = this.requests.get(clientId) || [];

    // Filter to requests within the current window
    const recentRequests = requests.filter(timestamp => now - timestamp < windowMs);

    // Check if limit exceeded
    if (recentRequests.length >= maxRequests) {
      const oldestRequest = recentRequests[0];
      const retryAfter = Math.ceil((oldestRequest + windowMs - now) / 1000);
      return { allowed: false, retryAfter };
    }

    // Add current request
    recentRequests.push(now);
    this.requests.set(clientId, recentRequests);

    return { allowed: true };
  }

  /**
   * Create rate limiting middleware
   */
  public middleware(getClientId: (request: FastifyRequest) => string) {
    return async (request: FastifyRequest, reply: FastifyReply) => {
      const result = this.checkLimit(getClientId(request));

      if (!result.allowed) {
        return reply
          .code(429)
          .header('Retry-After', String(result.retryAfter || 60))
          .send({
            error: 'Too Many Requests',
            message: `Rate limit exceeded. Maximum ${this.config.rateLimitPerMinute} requests per minute.`,
            retryAfter: result.retryAfter
          });
      }
    };
  }

  /**
   * Clean up old request records
   */
  private cleanup() {
    const now = Date.now();
    const windowMs = 60000;

    for (const [clientId, requests] of this.requests.entries()) {
      const recentRequests = requests.filter(timestamp => now - timestamp < windowMs);
      if (recentRequests.length === 0) {
        this.requests.delete(clientId);
      } else {
        this.requests.set(clientId, recentRequests);
      }
    }
  }
}

/**
 * Audit log entry
 */
export interface AuditLogEntry {
  timestamp: string;
  actor: string; // IP address of the client
  person?: string; // Who was signed in, or whose token it was
  action: string; // HTTP method and path
  resource: string; // Resource being accessed
  result: 'success' | 'failure' | 'denied';
  details?: Record<string, unknown>;
}

/** Of an address or the name of a browser. */
const MAX_LOGGED_LENGTH = 300;
/** Requests of strangers without a rate limit are not logged any more when the file of the day is this large. */
const MAX_LOG_BYTES = 50_000_000;

/**
 * Audit logger for security events. audit.log holds the current day. Earlier days are kept next to it
 * as audit-2026-01-31.log until they are older than auditLogRetentionDays.
 */
export class AuditLogger {
  private readonly logPath: string;
  private pending = '';
  private writing: Promise<void> = Promise.resolve();
  private day?: string;
  private size = 0;

  constructor(private readonly config: SecurityConfig) {
    this.logPath = config.auditLogPath ?? join(getGlobalDir(), 'audit.log');
  }

  /**
   * Initialize audit log (create directory if needed)
   */
  async initialize(): Promise<void> {
    if (!this.config.auditLogEnabled) {
      return;
    }

    try {
      await mkdir(dirname(this.logPath), { recursive: true, mode: 0o700 });
      await this.rotate();
    } catch (error) {
      console.error('Failed to initialize audit log:', error);
    }
  }

  /** Resolves when the entry is on disk. Requests do not wait for it. */
  log(entry: AuditLogEntry): Promise<void> {
    if (!this.config.auditLogEnabled) return Promise.resolve();
    this.pending += JSON.stringify(entry) + '\n';
    this.writing = this.writing.then(() => this.writePending());
    return this.writing;
  }

  /** Resolves when everything that was logged so far is on disk. */
  flush(): Promise<void> {
    return this.writing;
  }

  private async writePending(): Promise<void> {
    const lines = this.pending;
    if (!lines) return;
    this.pending = '';
    try {
      if (this.day !== today()) await this.rotate();
      await appendFile(this.logPath, lines, 'utf-8');
      this.size += Buffer.byteLength(lines);
    } catch (error) {
      console.error('Failed to write audit log:', error);
    }
  }

  /** Puts the entries of an earlier day aside and deletes files that are too old. */
  private async rotate(): Promise<void> {
    this.day = today();
    const extension = extname(this.logPath);
    const prefix = `${basename(this.logPath, extension)}-`;
    const dir = dirname(this.logPath);

    const lastWritten = await stat(this.logPath).then(stats => toDay(stats.mtime), error => {
      if (hasCode(error, 'ENOENT')) return this.day;
      throw error;
    });
    if (lastWritten !== this.day) await rename(this.logPath, join(dir, `${prefix}${lastWritten}${extension}`));
    this.size = existsSync(this.logPath) ? (await stat(this.logPath)).size : 0;

    const oldest = toDay(new Date(Date.now() - this.config.auditLogRetentionDays * 24 * 60 * 60 * 1000));
    for (const file of await readdir(dir)) {
      const day = file.startsWith(prefix) && file.endsWith(extension) ? file.slice(prefix.length, file.length - extension.length) : '';
      if (/^\d{4}-\d\d-\d\d$/.test(day) && day < oldest) await rm(join(dir, file), { force: true });
    }
  }

  /**
   * Create audit logging middleware
   */
  middleware(isUnlimited: (request: FastifyRequest) => boolean = () => false) {
    return async (request: FastifyRequest, reply: FastifyReply) => {
      const startTime = Date.now();
      // Before the answer: a missing file changes the route
      const unlimited = isUnlimited(request);

      // Log after response is sent using reply.then() which fires after response completes
      reply.then(
        () => {
          // A new day starts a new file, so the size only counts today
          if (unlimited && !request.person?.id && this.size > MAX_LOG_BYTES && this.day === today()) return;
          // What a browser brings back from the company login has a code in it
          const url = (request.url.startsWith('/api/auth/') ? request.url.split('?')[0]! : request.url).slice(0, MAX_LOGGED_LENGTH);
          const entry: AuditLogEntry = {
            timestamp: new Date().toISOString(),
            actor: request.ip || 'unknown',
            person: request.person?.username || undefined,
            action: `${request.method} ${url}`,
            resource: url,
            result: reply.statusCode < 400 ? 'success' : reply.statusCode === 401 || reply.statusCode === 403 ? 'denied' : 'failure',
            details: {
              statusCode: reply.statusCode,
              duration: Date.now() - startTime,
              userAgent: request.headers['user-agent']?.slice(0, MAX_LOGGED_LENGTH),
              token: request.person?.token,
              about: request.about
            }
          };

          // Nobody waits for the disk
          void this.log(entry);
        },
        () => {} // Ignore errors from reply.then
      );
    };
  }
}

function toDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function today(): string {
  return toDay(new Date());
}

/**
 * Security headers middleware
 * @param port - The port the dashboard is running on (used for CSP connect-src for WebSocket)
 */
export function createSecurityHeadersMiddleware(port?: number) {
  const actualPort = port || DEFAULT_DASHBOARD_PORT;

  // Build connect-src directive with WebSocket endpoints
  let connectSrc = `'self' ws://localhost:${actualPort} ws://127.0.0.1:${actualPort}`;

  if (process.env.NODE_ENV === 'development') {
    connectSrc += ` ws://localhost:${VITE_DEV_PORT} ws://127.0.0.1:${VITE_DEV_PORT}`;
  }

  return async (_request: FastifyRequest, reply: FastifyReply) => {
    // Add security headers
    reply.header('X-Content-Type-Options', 'nosniff'); // Prevent MIME type sniffing
    reply.header('X-Frame-Options', 'DENY'); // Prevent clickjacking
    reply.header('Cross-Origin-Resource-Policy', 'same-origin'); // Keep other sites from loading files of the dashboard
    reply.header('X-XSS-Protection', '1; mode=block'); // Enable XSS protection
    reply.header('Referrer-Policy', 'strict-origin-when-cross-origin'); // Prevent referrer leakage

    // CSP for dashboard
    // The dashboard loads nothing from other sites. Inline styles are needed for diagrams.
    // connect-src allows WebSocket connections to the dashboard on the actual port
    reply.header(
      'Content-Security-Policy',
      `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src ${connectSrc}; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none';`
    );
  };
}

/**
 * CORS configuration
 */
export function getCorsConfig(config: SecurityConfig): FastifyCorsOptions | false {
  if (!config.corsEnabled) {
    return false; // Disable CORS
  }

  return {
    origin: (origin, callback) => {
      // Allow requests with no origin (e.g., curl, Postman)
      if (!origin) {
        callback(null, true);
        return;
      }

      // Other origins get no CORS headers. The request guard has already rejected them.
      callback(null, config.allowedOrigins.includes(origin));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type']
  };
}

