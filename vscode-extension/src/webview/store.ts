import { useSyncExternalStore } from 'react';
import type { ProjectState, Tab } from '../shared/protocol';
import { save, saved } from './vscode';

/** What the extension sent last, and which tab is open. */
let state: ProjectState | null = null;
let tab: Tab = saved().tab ?? 'overview';
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const tell = () => listeners.forEach((listener) => listener());

export function setLatestState(next: ProjectState): void {
  state = next;
  tell();
}

export function setTab(next: Tab): void {
  tab = next;
  save({ tab });
  tell();
}

export const useProjectState = () => useSyncExternalStore(subscribe, () => state);
export const useTab = () => useSyncExternalStore(subscribe, () => tab);
