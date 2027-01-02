import i18n from 'i18next';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { setWriter } from '../lib/writer';
import { ApiError, getJson, SIGNED_OUT_EVENT, type SignInMethod } from './client';

/** From least to most, as in auth-mode.ts on the server. */
export const ROLES = ['viewer', 'reviewer', 'admin'] as const;
export type Role = (typeof ROLES)[number];

export interface Session {
  mode: 'off' | 'password' | 'accounts' | 'external';
  /** Chosen with the command, so the page cannot change it. */
  fixed: boolean;
  id: string;
  name: string;
  username: string;
  role: Role;
  /** How this person signed in. Missing without a login. */
  method?: SignInMethod['method'];
  /** What the company login is called, if there is one. */
  company?: string;
  /** Whether people can sign in with Active Directory. */
  directory?: boolean;
}

export interface NewToken {
  name: string;
  token: string;
}

interface AuthValue {
  /** Null for somebody who is not signed in. */
  session: Session | null;
  /** Nobody can sign in yet. */
  setup: boolean;
  /** How people can sign in. The server says so to somebody who is not signed in. */
  methods: SignInMethod[];
  /** The person chose to sign out. Otherwise the session ended by itself, maybe in the middle of a sentence. */
  left: boolean;
  /** Who was signed in last. */
  person?: string;
  /** Goes up when another person signs in, so that nothing of the one before stays on the page. */
  turn: number;
  /** Asks the server again who is signed in. */
  reload: (left?: boolean) => Promise<void>;
  /** After somebody has signed in on this page. */
  begin: () => Promise<void>;
  /** For a request that ends this session and begins another one. Until its answer is here, the page may hear that it is signed out, and does not believe it. */
  renewSession: (send: (signal: AbortSignal) => Promise<Response | null>) => Promise<Response | null>;
  /** A new password got no answer, so nobody knows which one counts. */
  unsure: boolean;
  /** The server shows a token only once. It stays here until the page is reloaded, so that the setups can contain it, and only for the person who made it. */
  newToken: NewToken | null;
  setNewToken: (token: NewToken | null) => void;
  error?: string;
  /** The server is older than this page: npx has replaced its files while it runs. */
  outdated?: boolean;
}

/** Until then, the page does not believe that it is signed out. Shorter than RENEWED_MS in accounts.ts. */
const MAX_WAIT_MS = 30_000;
/** The tabs of a browser tell each other, because one without a project or a connection does not hear it from the server. */
const CHANNEL = 'swm-person';
interface News {
  /** Who is signed in. */
  id: string;
  /** With a session that has just begun. */
  isNew?: boolean;
}
function tellTabs(news: News) {
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage(news);
  channel.close();
}

const AuthContext = createContext<AuthValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Pick<AuthValue, 'session' | 'setup' | 'methods' | 'left' | 'person' | 'turn' | 'error' | 'outdated'>>();
  const [made, setMade] = useState<(NewToken & { owner: string }) | null>(null);
  const [unsure, setUnsure] = useState(false);
  const renewing = useRef({ answer: Promise.resolve<unknown>(undefined), end: () => {} });
  const signedIn = useRef('');

  const reload = useCallback(async (left = false) => {
    try {
      const session = await getJson<Session>('/api/auth/session');
      // A late answer to the one before would take the place of this session
      if (session.id !== signedIn.current) renewing.current.end();
      signedIn.current = session.id;
      setUnsure(false);
      setWriter(session.mode === 'accounts' ? session.id : '');
      setState((before) => {
        const isOther = Boolean(before?.person && session.id && before.person !== session.id);
        return { session, setup: false, methods: [], left: false, person: session.id || before?.person, turn: (before?.turn ?? 0) + Number(isOther) };
      });
    } catch (error) {
      signedIn.current = '';
      if (left) {
        renewing.current.end();
        setUnsure(false);
      }
      const signedOut = error instanceof ApiError && error.status === 401;
      // The words of our own server about an address that it does not have. A proxy has others.
      const outdated = error instanceof ApiError && error.status === 404 && error.body?.error === 'Not found';
      setState((before) => ({ person: before?.person, turn: before?.turn ?? 0, session: null, left: left || before?.left === true, setup: signedOut && error.body?.setup === true, methods: (signedOut && error.body?.methods) || [], error: signedOut ? undefined : error instanceof ApiError ? String(error) : i18n.t('login.failed'), outdated }));
      if (signedOut) setMade(null);
    }
  }, []);
  const renewSession = useCallback(async (send: (signal: AbortSignal) => Promise<Response | null>) => {
    const request = new AbortController();
    let isOver = false;
    const answer = send(request.signal);
    const { end: endEarlier } = renewing.current;
    const end = () => {
      endEarlier();
      isOver = true;
      request.abort();
    };
    renewing.current = { answer, end };
    const timer = setTimeout(() => request.abort(), MAX_WAIT_MS);
    const res = await answer;
    clearTimeout(timer);
    setUnsure(!res && !isOver);
    if (res?.ok) tellTabs({ id: signedIn.current });
    return res;
  }, []);
  const begin = useCallback(async () => {
    await reload();
    tellTabs({ id: signedIn.current, isNew: true });
  }, [reload]);
  useEffect(() => {
    void reload();
    const onSignedOut = () => void renewing.current.answer.then(() => reload());
    addEventListener(SIGNED_OUT_EVENT, onSignedOut);
    return () => removeEventListener(SIGNED_OUT_EVENT, onSignedOut);
  }, [reload]);

  const id = state?.session?.id;
  useEffect(() => {
    const channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = ({ data }: MessageEvent<News>) => {
      if (data.isNew) renewing.current.end();
      if (data.id !== id) void reload();
    };
    if (id) channel.postMessage({ id });
    return () => channel.close();
  }, [id, reload]);

  // Somebody may have signed in, or set the password, in another tab
  const waiting = state?.session === null;
  useEffect(() => {
    if (!waiting) return;
    const onFocus = () => void reload();
    addEventListener('focus', onFocus);
    return () => removeEventListener('focus', onFocus);
  }, [waiting, reload]);

  const value = useMemo(
    () =>
      state && {
        ...state,
        reload,
        begin,
        renewSession,
        unsure,
        newToken: made && made.owner === state.session?.id ? made : null,
        setNewToken: (token: NewToken | null) => setMade(token && { ...token, owner: state.session!.id }),
      },
    [state, reload, begin, renewSession, unsure, made],
  );
  return value ? <AuthContext.Provider value={value}>{children}</AuthContext.Provider> : null;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

/** Whether agents and people need to prove who they are. */
export const useHasLogin = () => ['password', 'accounts'].includes(useAuth().session?.mode ?? '');

/** Whether several people use this dashboard, each with a name. Also known before somebody signs in. */
export function useIsTeam(): boolean {
  const { session, methods } = useAuth();
  return session ? session.mode === 'accounts' : methods.some((way) => way.method === 'local' && way.asksUsername);
}

/** Whether this person has the role, or one that may do more. The server checks it again. */
export function useMay(role: Role): boolean {
  const { session } = useAuth();
  return session !== null && ROLES.indexOf(session.role) >= ROLES.indexOf(role);
}
