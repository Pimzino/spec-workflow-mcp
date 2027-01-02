import { createHash } from 'crypto';
import { constants, promises as fs } from 'fs';
import type { FileHandle } from 'fs/promises';
import { UserError } from './errors.js';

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

/** A folder, a named pipe or a device. For whoever wants to read a document there is none, hence the code. */
export class NotAFileError extends Error {
  readonly code = 'ENOENT';
}

/** Specs and steering documents are Markdown. A link can have such a name and lead to another kind of file. */
export function checkMarkdown(realPath: string): string {
  if (!/\.md$/i.test(realPath)) throw new UserError('This document is a link to a file that does not end in .md, so it is not opened.', 404, ['host.notMarkdown']);
  return realPath;
}

/** Reading a named pipe waits for a writer, and a few of those stop every project. So only regular files are opened. */
async function openFile(realPath: string): Promise<FileHandle> {
  const refuse = () => new NotAFileError(`Not a regular file: ${realPath}`);
  if (!(await fs.stat(realPath)).isFile()) throw refuse();
  // It may have been replaced since. This flag keeps opening a pipe from waiting. Windows has neither.
  const file = await fs.open(realPath, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  if ((await file.stat()).isFile()) return file;
  await file.close();
  throw refuse();
}

/** Use this for every file that comes from a project. */
export async function readProjectBytes(realPath: string): Promise<Buffer> {
  const file = await openFile(realPath);
  try {
    return await file.readFile();
  } finally {
    await file.close();
  }
}

export async function readProjectText(realPath: string): Promise<string> {
  return (await readProjectBytes(realPath)).toString('utf-8');
}

const ATTEMPTS = 5;

/**
 * Reads text and time of one and the same state of a file. An open file stays the same one when an agent
 * replaces it, and a file that is written while it is read is read again.
 */
export async function readDocumentFile(realPath: string): Promise<DocumentFile> {
  for (let attempt = 1; ; attempt++) {
    const file = await openFile(realPath);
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
