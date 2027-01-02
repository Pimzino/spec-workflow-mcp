import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { SIGNED_OUT_EVENT } from './client';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handler = (data: any) => void;

interface WsValue {
  connected: boolean;
  subscribe: (type: string, handler: Handler) => void;
  unsubscribe: (type: string, handler: Handler) => void;
}

const WsContext = createContext<WsValue | undefined>(undefined);
/** The same number as in websocket-hub.ts. */
const SIGNED_OUT_CODE = 4401;
const FIRST_RETRY = 1_000;
const MAX_RETRY = 30_000;

export function WebSocketProvider({ children, projectId }: { children: ReactNode; projectId: string | null }) {
  const [connected, setConnected] = useState(false);
  const handlers = useRef(new Map<string, Set<Handler>>());

  useEffect(() => {
    if (!projectId) return;
    let socket: WebSocket;
    let timer: number | undefined;
    let delay = FIRST_RETRY;
    let stopped = false;

    const connect = () => {
      const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
      socket = new WebSocket(`${scheme}//${location.host}/ws?projectId=${encodeURIComponent(projectId)}`);
      let opened = false;
      socket.onopen = () => {
        opened = true;
        // Somebody else may have signed in while there was no connection
        if (delay > FIRST_RETRY) dispatchEvent(new Event(SIGNED_OUT_EVENT));
        delay = FIRST_RETRY;
        setConnected(true);
      };
      // Always retry. A restarting server closes with a clean code, and that is when we most need to come back.
      socket.onclose = ({ code }) => {
        if (stopped) return;
        setConnected(false);
        const signedOut = () => dispatchEvent(new Event(SIGNED_OUT_EVENT));
        if (code === SIGNED_OUT_CODE) signedOut();
        // The browser does not say why it was refused, and the session may have ended while there was no connection
        else if (!opened) void fetch('/api/auth/session').then(({ status }) => status === 401 && signedOut(), () => undefined);
        timer = window.setTimeout(connect, delay);
        delay = Math.min(delay * 1.5, MAX_RETRY);
      };
      socket.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data as string) as { type: string; projectId?: string; data?: unknown };
          if (message.type !== 'projects-update' && message.projectId !== projectId) return;
          handlers.current.get(message.type)?.forEach((handler) => handler(message.data));
        } catch (error) {
          console.error('Ignored a live update that could not be read', error);
        }
      };
    };
    connect();

    return () => {
      stopped = true;
      clearTimeout(timer);
      socket.close();
      setConnected(false);
    };
  }, [projectId]);

  const subscribe = useCallback((type: string, handler: Handler) => {
    const set = handlers.current.get(type) ?? new Set();
    handlers.current.set(type, set.add(handler));
  }, []);
  const unsubscribe = useCallback((type: string, handler: Handler) => {
    handlers.current.get(type)?.delete(handler);
  }, []);

  const value = useMemo(() => ({ connected, subscribe, unsubscribe }), [connected, subscribe, unsubscribe]);
  return <WsContext.Provider value={value}>{children}</WsContext.Provider>;
}

export function useWs(): WsValue {
  const ctx = useContext(WsContext);
  if (!ctx) throw new Error('useWs must be used within WebSocketProvider');
  return ctx;
}

/** Subscribes once and always calls the newest handler. */
export function useWsEvent<T>(type: string, handler: (data: T) => void) {
  const { subscribe, unsubscribe } = useWs();
  const latest = useRef(handler);
  useEffect(() => {
    latest.current = handler;
  });
  useEffect(() => {
    const listener = (data: T) => latest.current(data);
    subscribe(type, listener);
    return () => unsubscribe(type, listener);
  }, [type, subscribe, unsubscribe]);
}
