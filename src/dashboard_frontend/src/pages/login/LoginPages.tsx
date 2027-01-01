import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Trans, useTranslation } from 'react-i18next';
import { ExclamationTriangleIcon, EyeIcon, EyeSlashIcon } from '@heroicons/react/24/outline';
import { useAuth } from '../../api/AuthProvider';
import { isLocal } from '../../lib/address';
import { AUTH_LINK, AUTH_LINK_DOCKER } from '../../lib/links';
import { useUnsaved } from '../../lib/unsaved';
import { Button } from '../../ui/Button';
import { Field, Input } from '../../ui/Field';
import { IconButton } from '../../ui/IconButton';
import { Mark } from '../../ui/Mark';
import { ErrorState, WrappedCommand } from '../../ui/states';
import { NewTokenForm } from './NewTokenForm';

const MIN_PASSWORD_LENGTH = 12;

/** One narrow column, for pages before the dashboard itself. */
function Frame({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  useEffect(() => {
    document.title = `${title} · Spec Workflow`;
  }, [title]);
  return (
    <main className="mx-auto w-full max-w-[24rem] px-4 py-10 sm:pt-[14dvh]">
      <p className="mb-6 flex items-center gap-2 font-semibold">
        <Mark className="size-5" />
        Spec Workflow
      </p>
      <h1 className="text-xl font-semibold tracking-[-0.01em]">{title}</h1>
      {intro && <p className="mt-1 text-ink-2">{intro}</p>}
      <div className="mt-4 space-y-3">{children}</div>
    </main>
  );
}

const card = 'rounded-panel border border-line bg-paper p-5';

/** How to get a link that sets the password. */
export function Commands() {
  const { t } = useTranslation();
  return (
    <>
      {[
        [t('login.withNpx'), AUTH_LINK],
        [t('login.inDocker'), AUTH_LINK_DOCKER],
      ].map(([label, command]) => (
        <div key={command}>
          <p className="mb-1 text-ink-3">{label}</p>
          <WrappedCommand text={command!} what={label!} />
        </div>
      ))}
    </>
  );
}

/** The password can be looked at, because people type long ones on phones. */
function PasswordForm({ label, hint, submit, error, waiting, isNew, onSubmit }: { label: string; hint?: string; submit: string; error?: string; waiting?: boolean; isNew?: boolean; onSubmit: (password: string) => Promise<void> }) {
  const { t } = useTranslation();
  const [password, setPassword] = useState('');
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    await onSubmit(password);
    setBusy(false);
    input.current?.focus();
  };
  return (
    <form noValidate onSubmit={(e) => void send(e)} className={`${card} space-y-4`}>
      {error && (
        <p role="alert" className="flex items-start gap-2 text-bad">
          <ExclamationTriangleIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          {error}
        </p>
      )}
      {/* Lets password managers keep this apart from other logins. The server knows the only person. */}
      <input type="text" name="username" autoComplete="username" value="admin" readOnly hidden />
      <Field label={label} hint={hint}>
        {(props) => (
          <span className="relative block">
            <Input
              {...props}
              ref={input}
              type={shown ? 'text' : 'password'}
              name="password"
              autoComplete={isNew ? 'new-password' : 'current-password'}
              autoCapitalize="none"
              spellCheck={false}
              dir="ltr"
              required
              aria-invalid={error ? true : undefined}
              value={password}
              maxLength={128}
              onChange={(e) => setPassword(e.target.value)}
              className="pe-10"
            />
            <span className="absolute inset-y-0 end-0 flex items-center">
              <IconButton label={t(shown ? 'login.hide' : 'login.show')} aria-pressed={shown} onClick={() => setShown(!shown)} className="aria-pressed:bg-transparent">
                {shown ? <EyeSlashIcon /> : <EyeIcon />}
              </IconButton>
            </span>
          </span>
        )}
      </Field>
      <Button type="submit" variant="primary" loading={busy} disabled={waiting} className="w-full">
        {submit}
      </Button>
    </form>
  );
}

/** Not through the client: it would wait and try again by itself when there were too many tries. */
const post = (path: string, body: object) =>
  fetch(`/api/auth/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);

const secondsToWait = (res: Response) => Number(res.headers.get('Retry-After'));

/** What went wrong, for answers that every form can get. */
function useProblem() {
  const { t, i18n } = useTranslation();
  return (res: Response | null) => {
    if (res?.status !== 429) return t('login.failed');
    const seconds = secondsToWait(res);
    const [value, unit] = seconds < 60 ? [seconds, 'second'] : [Math.ceil(seconds / 60), 'minute'];
    return t('login.tooMany', { time: new Intl.NumberFormat(i18n.language, { style: 'unit', unit, unitDisplay: 'long' }).format(value) });
  };
}

function SignIn() {
  const { t } = useTranslation();
  const { reload } = useAuth();
  const unsaved = useUnsaved();
  const problem = useProblem();
  const [error, setError] = useState<string>();
  const [waiting, setWaiting] = useState(false);
  const signIn = async (password: string) => {
    if (!password) return setError(t('login.empty'));
    const res = await post('sign-in', { method: 'local', password });
    if (res?.ok) return reload();
    setError(res?.status === 401 ? t('login.wrong') : problem(res));
    if (res?.status !== 429) return;
    setWaiting(true);
    setTimeout(() => {
      setWaiting(false);
      setError(undefined);
    }, secondsToWait(res) * 1000);
  };
  return (
    <Frame title={t('login.signIn')} intro={unsaved && t('login.kept')}>
      <PasswordForm label={t('login.password')} submit={t('login.signIn')} error={error} waiting={waiting} onSubmit={signIn} />
      <details>
        <summary className="touch flex w-fit items-center gap-1.5 text-ink-3 before:content-['▸'] hover:text-ink in-open:before:content-['▾'] rtl:before:content-['◂'] rtl:in-open:before:content-['▾']">{t('login.forgot')}</summary>
        <div className="mt-2 space-y-3">
          <p className="text-ink-2">{t('login.forgotHint')}</p>
          <Commands />
        </div>
      </details>
    </Frame>
  );
}

/** The login is on, but only somebody at the computer can say what the password is. */
function GetTheLink() {
  const { t } = useTranslation();
  return (
    <Frame title={t('login.oneStep')} intro={t('login.oneStepHint')}>
      <Commands />
      <p className="text-ink-3">{t('login.whoGetsLink')}</p>
    </Frame>
  );
}

function SetPassword({ code, onDone }: { code: string; onDone: () => Promise<void> }) {
  const { t } = useTranslation();
  const problem = useProblem();
  const [error, setError] = useState<string>();
  const [gone, setGone] = useState(false);
  const save = async (password: string) => {
    if (password.length < MIN_PASSWORD_LENGTH) return setError(t('login.tooShort', { min: MIN_PASSWORD_LENGTH }));
    const res = await post('link', { code, password });
    if (res?.ok) await onDone();
    else if (res?.status === 410) setGone(true);
    else setError(problem(res));
  };
  if (gone) {
    return (
      <Frame title={t('login.linkGone')} intro={t('login.linkGoneHint')}>
        <Commands />
      </Frame>
    );
  }
  return (
    <Frame title={t('login.setTitle')}>
      <PasswordForm label={t('login.password')} hint={t('login.passwordHint', { min: MIN_PASSWORD_LENGTH })} submit={t('login.set')} error={error} isNew onSubmit={save} />
      <p className="text-ink-3">{t('login.linkOnce')}</p>
    </Frame>
  );
}

function ConnectAgents({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <Frame title={t('login.agents')} intro={<Trans i18nKey="login.agentsHint" components={{ code: <code className="font-mono text-sm" /> }} />}>
      <div className={card}>
        <NewTokenForm
          wide
          onCreated={() => {
            onDone();
            navigate('/connect');
          }}
        />
      </div>
      <Button className="w-full" onClick={onDone}>
        {t('login.skip')}
      </Button>
      <p className="text-ink-3">{t('login.later')}</p>
    </Frame>
  );
}

/** Over everything, also over an open dialog. Only signing in takes it away. */
function Cover({ children }: { children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  return (
    <dialog
      ref={dialog}
      onCancel={(e) => e.preventDefault()}
      onClose={() => dialog.current?.showModal()} // Browsers let Escape close it all the same after a while
      onKeyDown={(e) => e.key === 'Escape' && e.preventDefault()}
      className="fixed inset-0 h-dvh max-h-none w-dvw max-w-none overflow-y-auto bg-canvas text-ink"
    >
      {children}
    </dialog>
  );
}

/** Shows the dashboard only to somebody who may see it. */
export function LoginGate({ children }: { children: ReactNode }) {
  const { session, left } = useAuth();
  const unsaved = useUnsaved();
  const screen = useLoginScreen();
  // When the session ends by itself, text that somebody is writing waits below the sign-in
  const keep = screen !== null && unsaved && !left && !session;
  return (
    <>
      {(screen === null || keep) && children}
      {keep ? <Cover>{screen}</Cover> : screen}
    </>
  );
}

/** What stands in front of the dashboard, if anything does. */
function useLoginScreen(): ReactNode {
  const { t } = useTranslation();
  const { session, setup, error, reload } = useAuth();
  const { pathname, hash } = useLocation();
  const navigate = useNavigate();
  const [welcome, setWelcome] = useState(false);
  const code = pathname === '/setup' ? hash.slice(1) : '';

  if (error) {
    return (
      <Frame title="Spec Workflow">
        <ErrorState title={t('ui.loadFailed')} detail={error} onRetry={() => void reload()} />
      </Frame>
    );
  }
  const hasLogin = !session || session.mode === 'password';
  if (hasLogin && location.protocol !== 'https:' && !isLocal(location.hostname)) {
    return (
      <Frame title={t('login.notEncrypted')} intro={t('login.notEncryptedHint')}>
        {null}
      </Frame>
    );
  }
  if (hasLogin && code) {
    const isFirst = setup;
    return (
      <SetPassword
        code={code}
        onDone={async () => {
          setWelcome(isFirst);
          navigate('/', { replace: true });
          await reload();
        }}
      />
    );
  }
  if (!session) return setup ? <GetTheLink /> : <SignIn />;
  if (pathname === '/setup') return <Navigate to="/" replace />;
  return welcome ? <ConnectAgents onDone={() => setWelcome(false)} /> : null;
}
