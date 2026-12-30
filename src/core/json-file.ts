import { promises as fs } from 'fs';
import { withFileLock, writeFileAtomic } from './atomic-file.js';
import { hasCode } from './errors.js';
import { ensureGlobalDir } from './global-dir.js';

/**
 * A JSON file in the global folder that several processes read and change.
 * `parse` turns whatever is in the file into valid data; it receives undefined when there is no file.
 */
export class JsonFile<T> {
  private lastGood?: string;

  constructor(readonly path: string, private readonly parse: (raw: unknown) => T) {}

  /** Never fails because of what is in the file: a broken file reads as the last good version. */
  async read(): Promise<T> {
    try {
      return (await this.load()).data;
    } catch (error) {
      console.error(`Cannot read ${this.path}:`, error);
      return this.fallback();
    }
  }

  /** Reads, changes and writes the file while nobody else can. Writes only if something changed. */
  async update<R>(change: (data: T) => R | Promise<R>): Promise<R> {
    await ensureGlobalDir();
    return withFileLock(this.path, async () => {
      const { data, content, broken } = await this.load();
      if (broken) await this.backUp();
      const result = await change(data);
      const next = JSON.stringify(data, null, 2);
      if (next !== content) await writeFileAtomic(this.path, next);
      this.lastGood = next;
      return result;
    });
  }

  private async load(): Promise<{ data: T; content?: string; broken?: boolean }> {
    let content: string;
    try {
      content = await fs.readFile(this.path, 'utf-8');
    } catch (error) {
      if (hasCode(error, 'ENOENT')) return { data: this.parse(undefined) };
      throw error;
    }
    if (!content.trim()) return { data: this.fallback(), content };
    try {
      const data = this.parse(JSON.parse(content));
      this.lastGood = content;
      return { data, content };
    } catch (error) {
      console.error(`${this.path} is damaged:`, error instanceof Error ? error.message : error);
      return { data: this.fallback(), content, broken: true };
    }
  }

  private fallback(): T {
    return this.parse(this.lastGood === undefined ? undefined : JSON.parse(this.lastGood));
  }

  private async backUp(): Promise<void> {
    const backupPath = `${this.path}.corrupted.${Date.now()}`;
    await fs.copyFile(this.path, backupPath).catch(() => {});
    console.error(`A copy of the damaged file is at ${backupPath}`);
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
