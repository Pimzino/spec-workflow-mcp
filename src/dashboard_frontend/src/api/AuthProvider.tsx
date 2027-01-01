import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ApiError, getJson, SIGNED_OUT_EVENT } from './client';

export interface Session {
  mode: 'off' | 'password' | 'external';
  /** Chosen with the command, so the page cannot change it. */
  fixed: boolean;
}

export interface NewToken {
  name: string;
  token: string;
}

interface AuthValue {
  /** Null for somebody who is not signed in. */
  session: Session | null;
  /** Nobody has a password yet. */
  setup: boolean;
  /** The person chose to sign out. Otherwise the session ended by itself, maybe in the middle of a sentence. */
  left: boolean;
  /** Asks the server again who is signed in. */
  reload: (left?: boolean) => Promise<void>;
  /** The server shows a token only once. It stays here until the page is reloaded, so that the setups can contain it. */
  newToken: NewToken | null;
  setNewToken: (token: NewToken | null) => void;
  error?: string;
}

const AuthContext = createContext<AuthValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Pick<AuthValue, 'session' | 'setup' | 'left' | 'error'>>();
  const [newToken, setNewToken] = useState<NewToken | null>(null);

  const reload = useCallback(async (left = false) => {
    try {
      const session = await getJson<Session>('/api/auth/session');
      setState({ session, setup: false, left: false });
    } catch (error) {
      const signedOut = error instanceof ApiError && error.status === 401;
      setState((before) => ({ session: null, left: left || before?.left === true, setup: signedOut && error.body?.setup === true, error: signedOut ? undefined : String(error) }));
      if (signedOut) setNewToken(null);
    }
  }, []);
  useEffect(() => {
    void reload();
    const onSignedOut = () => void reload();
    addEventListener(SIGNED_OUT_EVENT, onSignedOut);
    return () => removeEventListener(SIGNED_OUT_EVENT, onSignedOut);
  }, [reload]);

  // Somebody may have signed in, or set the password, in another tab
  const waiting = state?.session === null;
  useEffect(() => {
    if (!waiting) return;
    const onFocus = () => void reload();
    addEventListener('focus', onFocus);
    return () => removeEventListener('focus', onFocus);
  }, [waiting, reload]);

  const value = useMemo(() => state && { ...state, reload, newToken, setNewToken }, [state, reload, newToken]);
  return value ? <AuthContext.Provider value={value}>{children}</AuthContext.Provider> : null;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

/** Whether agents and people need to prove who they are. */
export const useHasLogin = () => useAuth().session?.mode === 'password';
