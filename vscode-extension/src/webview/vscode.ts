import type { FromWebview, Tab } from '../shared/protocol';

interface Saved {
  tab?: Tab;
}

declare function acquireVsCodeApi(): {
  postMessage(message: FromWebview): void;
  getState(): Saved | undefined;
  setState(state: Saved): void;
};

const api = acquireVsCodeApi();

export const send = (message: FromWebview): void => api.postMessage(message);
export const saved = (): Saved => api.getState() ?? {};
export const save = (state: Saved): void => api.setState(state);
