import { realpath } from 'fs/promises';
import { resolve } from 'path';
import * as vscode from 'vscode';

/** An editor whose text is not in the file yet. All views of one document count as one. */
export interface Unsaved {
  /** Missing when the editor of another extension does not tell. */
  text?: string;
  /** Whether the editor still has the text it had when it was found. */
  isUnchanged(): boolean;
  /** The text that was saved, or undefined when VS Code could not save. An editor that does not tell gives an empty object. */
  save(): Promise<{ text?: string } | undefined>;
}

/** Windows and macOS do not tell upper and lower case apart. */
export function fileKey(path: string): string {
  const absolute = resolve(path);
  return process.platform === 'linux' ? absolute : absolute.toLowerCase();
}

/** The same file can be open under two addresses, when a folder is a link. */
const realKey = async (path: string) => fileKey(await realpath(path).catch(() => path));

/** Finds every editor with changes of this file, also those that are not on screen. */
export async function findUnsaved(path: string): Promise<Unsaved[]> {
  const wanted = await realKey(path);
  const isOfFile = async (uri: vscode.Uri) => ['file', 'untitled'].includes(uri.scheme) && (await realKey(uri.fsPath)) === wanted;
  const found: Unsaved[] = [];
  for (const document of vscode.workspace.textDocuments) {
    if (!document.isDirty || !(await isOfFile(document.uri))) continue;
    const text = document.getText();
    found.push({
      text,
      isUnchanged: () => document.getText() === text,
      async save() {
        // A new document becomes another one when it is saved
        if (document.isUntitled) return (await vscode.workspace.save(document.uri)) && { text };
        // Saving may tidy the text, for example with a formatter
        return (await document.save()) && !document.isDirty ? { text: document.getText() } : undefined;
      },
    });
  }
  for (const { input, isDirty } of vscode.window.tabGroups.all.flatMap(({ tabs }) => tabs)) {
    if (!isDirty || !(input instanceof vscode.TabInputCustom)) continue;
    const { uri } = input;
    const isText = vscode.workspace.textDocuments.some((document) => document.uri.toString() === uri.toString());
    if (!isText && (await isOfFile(uri))) found.push({ isUnchanged: () => true, save: async () => (await vscode.workspace.save(uri)) && {} });
  }
  return found;
}
