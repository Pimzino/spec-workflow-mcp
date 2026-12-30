import * as vscode from 'vscode';
import { plainText } from './plain';

/** Titles, names and paths come from files. The extension shows messages only through these functions, so they stay plain text. */
export const showInfo = (message: string, ...buttons: string[]) => vscode.window.showInformationMessage(plainText(message), ...buttons);
export const showWarning = (message: string) => vscode.window.showWarningMessage(plainText(message));
export const showError = (message: string, ...buttons: string[]) => vscode.window.showErrorMessage(plainText(message), ...buttons);

/** A question that has to be answered. Returns undefined when it is cancelled. */
export const ask = (question: string, detail: string, ...buttons: string[]) =>
  vscode.window.showWarningMessage(plainText(question), { modal: true, detail: plainText(detail) }, ...buttons);

export const askForText = (options: vscode.InputBoxOptions & { title: string; prompt: string }) =>
  vscode.window.showInputBox({ ...options, title: plainText(options.title), prompt: plainText(options.prompt), ignoreFocusOut: true });
