import * as vscode from 'vscode';
import { plainText } from './plain';

/** Titles, names and paths come from files. The extension shows messages only through these functions, so they stay plain text. */
export const showInfo = (message: string, ...buttons: string[]) => vscode.window.showInformationMessage(plainText(message), ...buttons);
export const showWarning = (message: string) => vscode.window.showWarningMessage(plainText(message));
export const showError = (message: string, ...buttons: string[]) => vscode.window.showErrorMessage(plainText(message), ...buttons);

/** A question that has to be answered. Returns undefined when it is cancelled. */
export const ask = (question: string, detail: string, ...buttons: string[]) =>
  vscode.window.showWarningMessage(plainText(question), { modal: true, detail: plainText(detail) }, ...buttons);

interface TextQuestion {
  title: string;
  prompt: string;
  placeholder: string;
  value?: string;
  /** Says what is wrong with a text. */
  validate?: (text: string) => string | undefined;
  /** Gets every change at once, also of a text that is not sent in the end. */
  onChange?: (text: string) => void;
}

/** Returns undefined when it is cancelled. */
export function askForText({ title, prompt, placeholder, value = '', validate, onChange }: TextQuestion): Promise<string | undefined> {
  const input = vscode.window.createInputBox();
  // The cursor goes behind the text. Selected, the next key would delete it.
  Object.assign(input, { title: plainText(title), prompt: plainText(prompt), placeholder, value, valueSelection: [value.length, value.length], ignoreFocusOut: true });
  return new Promise((resolve) => {
    input.onDidChangeValue((text) => {
      input.validationMessage = validate?.(text);
      onChange?.(text);
    });
    input.onDidAccept(() => {
      input.validationMessage = validate?.(input.value);
      if (input.validationMessage) return;
      resolve(input.value);
      input.hide();
    });
    input.onDidHide(() => {
      resolve(undefined);
      input.dispose();
    });
    input.show();
  });
}
