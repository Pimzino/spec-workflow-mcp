import { createHash } from 'crypto';
import { promises as fs } from 'fs';

export interface DocumentFile {
  content: string;
  modifiedAt: Date;
  /** Also moves when a file with an old date takes the place of another one. */
  changedAt: Date;
  /** Names exactly this content. Times are not enough: two changes in a row can carry the same one. */
  version: string;
}

export function getVersion(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('base64url');
}

const ATTEMPTS = 5;

/**
 * Reads text and time of one and the same state of a file. An open file stays the same one when an agent
 * replaces it, and a file that is written while it is read is read again.
 */
export async function readDocumentFile(realPath: string): Promise<DocumentFile> {
  for (let attempt = 1; ; attempt++) {
    const file = await fs.open(realPath, 'r');
    try {
      const before = await file.stat();
      const bytes = await file.readFile();
      const after = await file.stat();
      if ((before.mtimeMs === after.mtimeMs && before.size === after.size) || attempt === ATTEMPTS) {
        return { content: bytes.toString('utf-8'), modifiedAt: before.mtime, changedAt: new Date(Math.max(before.mtimeMs, before.ctimeMs)), version: getVersion(bytes) };
      }
    } finally {
      await file.close();
    }
  }
}
