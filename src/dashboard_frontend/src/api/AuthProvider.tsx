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
  /** For a request that ends this session and begins another one. Until its answer is here, the page may hear that it is signed out, and does not believe it. */
  renewSession: <T>(answer: Promise<T>) => Promise<T>;
  /** The server shows a token only once. It stays here until the page is reloaded, so that the setups can contain it, and only for the person who made it. */
  newToken: NewToken | null;
  setNewToken: (token: NewToken | null) => void;
  error?: string;
  /** The server is older than this page: npx has replaced its files while it runs. */
  outdated?: boolean;
}

const AuthContext = createContext<AuthValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Pick<AuthValue, 'session' | 'setup' | 'methods' | 'left' | 'person' | 'turn' | 'error' | 'outdated'>>();
  const [made, setMade] = useState<(NewToken & { owner: string }) | null>(null);

  const reload = useCallback(async (left = false) => {
    try {
      const session = await getJson<Session>('/api/auth/session');
      setWriter(session.mode === 'accounts' ? session.id : '');
      setState((before) => {
        const isOther = Boolean(before?.person && session.id && before.person !== session.id);
        return { session, setup: false, methods: [], left: false, person: session.id || before?.person, turn: (before?.turn ?? 0) + Number(isOther) };
      });
    } catch (error) {
      const signedOut = error instanceof ApiError && error.status === 401;
      // The words of our own server about an address that it does not have. A proxy has others.
      const outdated = error instanceof ApiError && error.status === 404 && error.body?.error === 'Not found';
      setState((before) => ({ person: before?.person, turn: before?.turn ?? 0, session: null, left: left || before?.left === true, setup: signedOut && error.body?.setup === true, methods: (signedOut && error.body?.methods) || [], error: signedOut ? undefined : String(error), outdated }));
      if (signedOut) setMade(null);
    }
  }, []);
  const renewing = useRef<Promise<unknown>>(Promise.resolve());
  const renewSession = useCallback(<T,>(answer: Promise<T>) => {
    renewing.current = answer;
    return answer;
  }, []);
  useEffect(() => {
    void reload();
    const onSignedOut = () => void renewing.current.then(() => reload());
    addEventListener(SIGNED_OUT_EVENT, onSignedOut);
    return () => removeEventListener(SIGNED_OUT_EVENT, onSignedOut);
  }, [reload]);

  // The tabs of a browser tell each other, because one without a project or a connection does not hear it from the server
  const id = state?.session?.id;
  useEffect(() => {
    if (!id) return;
    const channel = new BroadcastChannel('swm-person');
    channel.onmessage = ({ data }) => data !== id && void reload();
    channel.postMessage(id);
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
        renewSession,
        newToken: made && made.owner === state.session?.id ? made : null,
        setNewToken: (token: NewToken | null) => setMade(token && { ...token, owner: state.session!.id }),
      },
    [state, reload, renewSession, made],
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
