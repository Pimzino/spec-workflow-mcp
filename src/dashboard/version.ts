import { readFileSync } from 'fs';
import { packageFile } from '../package-files.js';

const LATEST_URL = 'https://registry.npmjs.org/@pimzino/spec-workflow-mcp/latest';
const REFRESH_MS = 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 5000;

export function getRunningVersion(): string {
  try {
    const packageJson = JSON.parse(readFileSync(packageFile('package.json'), 'utf-8')) as { version?: string };
    return packageJson.version ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

/** Asks npm for the newest version in the background, at most once a day. Nothing waits for the answer. */
export class LatestVersion {
  private latest: string | null = null;
  private checkedAt = 0;
  private readonly abort = new AbortController();

  /** The newest known version, or null when npm has not answered. */
  get(): string | null {
    if (Date.now() - this.checkedAt > REFRESH_MS) {
      this.checkedAt = Date.now();
      void this.refresh();
    }
    return this.latest;
  }

  stop(): void {
    this.abort.abort();
  }

  private async refresh(): Promise<void> {
    try {
      const response = await fetch(LATEST_URL, { signal: AbortSignal.any([this.abort.signal, AbortSignal.timeout(TIMEOUT_MS)]) });
      const { version } = await response.json() as { version?: unknown };
      if (response.ok && typeof version === 'string') this.latest = version;
    } catch {
      // Offline, or npm is slow. The dashboard works without it.
    }
  }
}
