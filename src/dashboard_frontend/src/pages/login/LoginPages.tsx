import { Fragment, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Trans, useTranslation } from 'react-i18next';
import { useAuth, useHasLogin, useIsTeam } from '../../api/AuthProvider';
import { isLocal } from '../../lib/address';
import { AUTH_LINK, AUTH_LINK_DOCKER } from '../../lib/links';
import { useTime } from '../../lib/time';
import { useUnsaved } from '../../lib/unsaved';
import { Button, buttonClass } from '../../ui/Button';
import { Mark } from '../../ui/Mark';
import { ErrorState, WrappedCommand } from '../../ui/states';
import { HiddenUsername, isUsername, MIN_PASSWORD_LENGTH, NameField, PasswordField, Problem, secondsToWait, sendOnce, sendPassword, UsernameField, useProblem } from './fields';
import { NewTokenForm } from './NewTokenForm';
import { tellPage, toProblem } from './Confirm';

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

/** How somebody at the computer gets a link. Once there are accounts, the command has to say for whom. */
function Commands({ username }: { username?: string }) {
  const { t } = useTranslation();
  return (
    <>
      {[
        [t('login.withNpx'), AUTH_LINK],
        [t('login.inDocker'), AUTH_LINK_DOCKER],
      ].map(([label, command]) => (
        <div key={command}>
          <p className="mb-1 text-ink-3">{label}</p>
          <WrappedCommand text={username ? `${command} ${username}` : command!} what={label!} />
        </div>
      ))}
    </>
  );
}

/** The first empty field gets the focus, at the start and after a mistake. Otherwise the one with the mistake, or the password. */
function CardForm({ error, submit, waiting, first, children, onSubmit }: { error?: string; submit: string; waiting?: boolean; /** Another way, which most people take. */ first?: ReactNode; children: ReactNode; onSubmit: () => Promise<void> | void }) {
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const focus = () => {
    const fields = [...(form.current?.querySelectorAll<HTMLInputElement>('input:not([hidden])') ?? [])];
    const wrong = fields.filter((field) => field.ariaInvalid === 'true');
    (fields.find(({ value }) => !value) ?? (wrong.length === 1 ? wrong[0] : fields.at(-1)))?.focus();
  };
  useEffect(() => (first ? form.current?.querySelector('a')?.focus() : focus()), []);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    await onSubmit();
    setBusy(false);
    // The mistake is on the page after this
    setTimeout(focus);
  };
  return (
    <form ref={form} noValidate onSubmit={(e) => void send(e)} className={`${card} space-y-4`}>
      <Problem text={error} />
      {first}
      {children}
      <Button type="submit" variant={first ? 'secondary' : 'primary'} loading={busy} disabled={waiting} className="w-full">
        {submit}
      </Button>
    </form>
  );
}

function SignIn() {
  const { t } = useTranslation();
  const { begin, methods, unsure } = useAuth();
  const unsaved = useUnsaved();
  const problem = useProblem();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const { pathname, search, hash } = useLocation();
  // The company login brings people back with what went wrong
  const returned = pathname === '/sign-in' && hash ? t(toProblem(hash.slice(1))) : undefined;
  const [error, setError] = useState(returned);
  const [waiting, setWaiting] = useState(false);
  /** Not when the server is down or somebody has to wait: then nothing is wrong with what they typed. */
  const [invalid, setInvalid] = useState<true>();
  const asksUsername = methods.some((way) => way.method === 'local' && way.asksUsername);
  const company = methods.find((way) => way.method === 'sso');
  const hasDirectory = methods.some((way) => way.method === 'ad');
  const [wantsLocal, setWantsLocal] = useState(false);
  // A password goes only to the way that is on the page
  const isWindows = hasDirectory && !wantsLocal;
  const hasOther = company !== undefined || hasDirectory;
  const signIn = async () => {
    setInvalid(true);
    if (!password || (asksUsername && !username)) return setError(t(asksUsername ? 'login.emptyBoth' : 'login.empty'));
    if (isWindows && /[@\\]/.test(username)) return setError(t('directory.usernameHint'));
    const res = await sendOnce('sign-in', { method: isWindows ? 'ad' : 'local', password, ...(asksUsername && { username: username.trim() }) });
    if (res?.ok) return begin();
    if (res?.status !== 401) setInvalid(undefined);
    // Sending the same one again would only use up a try
    if (isWindows) setPassword('');
    setError(res?.status === 401 ? t(isWindows ? 'directory.refused' : asksUsername ? 'login.wrongBoth' : 'login.wrong') : problem(res, isWindows));
    if (res?.status !== 429) return;
    setWaiting(true);
    setTimeout(() => {
      setWaiting(false);
      setError(undefined);
    }, secondsToWait(res) * 1000);
  };
  const moved = company && !company.address ? t('company.problem.moved') : undefined;
  return (
    <Frame title={t('login.signIn')} intro={[unsaved && t('login.kept'), unsure && t('login.unsure')].filter(Boolean).join(' ')}>
      <CardForm
        key={isWindows ? 'ad' : 'local'}
        submit={t('login.signIn')}
        error={error ?? moved}
        waiting={waiting}
        onSubmit={signIn}
        first={
          company?.address && (
            <>
              {/* In a new tab when there is unsaved text on this page, which a visit to another site would end */}
              <a href={`${company.address}/api/auth/sso?to=${encodeURIComponent(pathname === '/sign-in' ? '/' : pathname + search)}`} target={unsaved ? '_blank' : undefined} className={buttonClass('primary', 'md', 'w-full')}>
                <bdi className="truncate">{t('company.continue', { name: company.name })}</bdi>
              </a>
              <p className="flex items-center gap-3 text-sm text-ink-3 before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">{t('company.or')}</p>
            </>
          )
        }
      >
        {/* The server knows the only person */}
        {asksUsername ? (
          <UsernameField label={isWindows ? t('directory.username') : hasOther ? t('login.dashboardUsername') : undefined} hint={isWindows ? t('directory.usernameHint') : undefined} value={username} onChange={setUsername} invalid={invalid} />
        ) : (
          <HiddenUsername />
        )}
        {/* With two ways in, people would type the password of their company here */}
        <PasswordField label={t(isWindows ? 'directory.password' : hasOther ? 'login.dashboardPassword' : 'login.password')} value={password} onChange={setPassword} invalid={invalid} />
      </CardForm>
      {hasDirectory && (
        <button
          type="button"
          className="touch text-ink-2 underline underline-offset-4 hover:text-ink"
          onClick={() => {
            setWantsLocal(!wantsLocal);
            setPassword('');
            setError(undefined);
            setInvalid(undefined);
            setWaiting(false);
          }}
        >
          {t(wantsLocal ? 'directory.useDirectory' : 'directory.useLocal')}
        </button>
      )}
      {!isWindows && <details>
        <summary className="touch flex w-fit items-center gap-1.5 text-ink-3 before:content-['▸'] hover:text-ink in-open:before:content-['▾'] rtl:before:content-['◂'] rtl:in-open:before:content-['▾']">{t(hasOther ? 'login.forgotDashboard' : 'login.forgot')}</summary>
        <div className="mt-2 space-y-3">
          <p className="text-ink-2">{t(asksUsername ? 'login.askAdmin' : 'login.forgotHint')}</p>
          {/* Without brackets, which a terminal would take for something else */}
          <Commands username={asksUsername ? (isUsername(username) ? username : 'USERNAME') : undefined} />
        </div>
      </details>}
    </Frame>
  );
}

/** The window of the company login ends here. The page that opened it goes on. */
function BackFromCompany({ hash }: { hash: string }) {
  const { t } = useTranslation();
  const answer = new URLSearchParams(hash.slice(1));
  const [confirmation, problem] = [answer.get('confirmation'), answer.get('problem')];
  useEffect(() => {
    tellPage(confirmation ? { confirmation } : problem ? { problem } : { tried: true });
    window.close();
    // Once, because a code works once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Frame title={t(problem ? 'company.backFailed' : 'company.back')} intro={problem ? undefined : t('company.backHint')}>
      {problem && (
        <>
          <Problem text={t(toProblem(problem))} />
          <p className="text-ink-2">{t('company.backFailedHint')}</p>
        </>
      )}
    </Frame>
  );
}

/** The login is on, but only somebody at the computer can create the first account or say what the password is. */
function GetTheLink() {
  const { t } = useTranslation();
  const isTeam = useIsTeam();
  return (
    <Frame title={t('login.oneStep')} intro={t(isTeam ? 'login.oneStepTeam' : 'login.oneStepHint')}>
      <Commands />
      <p className="text-ink-3">{t('login.whoGetsLink')}</p>
    </Frame>
  );
}

interface LinkInfo {
  /** Null for the first account. */
  person: { name?: string; username?: string } | null;
  expiresAt: string;
}

/** A link sets the password of one person. For the first account, that person also chooses a name. */
function OpenLink({ code, onDone }: { code: string; onDone: () => Promise<void> }) {
  const { t } = useTranslation();
  const { setup } = useAuth();
  const isTeam = useIsTeam();
  const problem = useProblem();
  const time = useTime();
  const [info, setInfo] = useState<LinkInfo>();
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>();
  const [wrong, setWrong] = useState<{ name?: string; username?: string; password?: string }>({});
  const [gone, setGone] = useState(false);
  const refused = (res: Response | null) => (res?.status === 410 ? setGone(true) : setError(problem(res)));
  useEffect(() => {
    void sendOnce('link/person', { code }).then(async (res) => {
      // Also after a refusal, because a request stays open until its answer is read
      const answer = (await res?.json().catch(() => null)) as LinkInfo;
      if (res?.ok) setInfo(answer);
      else refused(res);
    });
    // Only once for each link
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  const person = info?.person;
  const save = async () => {
    setError(undefined);
    const mistakes = {
      ...(!person && !name.trim() && { name: t('people.nameMissing') }),
      ...(!person && !isUsername(username) && { username: t('people.usernameHint') }),
      ...(password.length < MIN_PASSWORD_LENGTH && { password: t('login.tooShort', { min: MIN_PASSWORD_LENGTH }) }),
    };
    setWrong(mistakes);
    if (Object.keys(mistakes).length) return;
    const res = await sendPassword('link', { code, password, ...(!person && { name, username }) });
    if (res?.ok) await onDone();
    else if (res) refused(res);
    else setError(t('login.unsure'));
  };
  if (gone) {
    return (
      <Frame title={t('login.linkGone')} intro={t(isTeam && !setup ? 'login.linkGoneTeam' : 'login.linkGoneHint')}>
        <Commands username={isTeam && !setup ? 'USERNAME' : undefined} />
      </Frame>
    );
  }
  if (!info) return error ? <Frame title="Spec Workflow"><Problem text={error} /></Frame> : null;
  return (
    <Frame
      title={t(person ? 'login.setTitle' : 'login.first')}
      intro={person ? person.username && <Trans i18nKey="login.setFor" values={person} components={{ b: <bdi className="font-medium text-ink" /> }} /> : t('login.firstHint')}
    >
      <CardForm submit={t(person ? 'login.set' : 'login.create')} error={error} onSubmit={save}>
        {person ? (
          <HiddenUsername value={person.username} />
        ) : (
          <>
            <NameField value={name} onChange={setName} hint={t('login.nameHint')} error={wrong.name} />
            <UsernameField value={username} onChange={setUsername} hint={t('people.usernameHint')} error={wrong.username} />
          </>
        )}
        <PasswordField isNew label={t('login.password')} hint={t('login.passwordHint', { min: MIN_PASSWORD_LENGTH })} value={password} onChange={setPassword} error={wrong.password} />
      </CardForm>
      <p className="text-ink-3">{t('login.linkOnce', { time: time.absolute(info.expiresAt) })}</p>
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
  const { session, left, turn } = useAuth();
  const unsaved = useUnsaved();
  const screen = useLoginScreen();
  // When the session ends by itself, text that somebody is writing waits below the sign-in
  const keep = screen !== null && unsaved && !left && !session;
  return (
    <>
      {(screen === null || keep) && <Fragment key={turn}>{children}</Fragment>}
      {keep ? <Cover>{screen}</Cover> : screen}
    </>
  );
}

/** What stands in front of the dashboard, if anything does. */
function useLoginScreen(): ReactNode {
  const { t } = useTranslation();
  const { session, setup, error, outdated, unsure, reload, begin } = useAuth();
  const { pathname, hash } = useLocation();
  const navigate = useNavigate();
  const isSignedInWithLogin = useHasLogin();
  const [welcome, setWelcome] = useState(false);
  const code = pathname === '/setup' ? hash.slice(1) : '';

  if (error) {
    return (
      <Frame title="Spec Workflow" intro={unsure && t('login.unsure')}>
        <ErrorState title={t(outdated ? 'ui.updated' : 'ui.loadFailed')} detail={outdated ? t('ui.updatedHint') : error} onRetry={() => void reload()} />
      </Frame>
    );
  }
  if (pathname === '/signed-in') return <BackFromCompany hash={hash} />;
  const hasLogin = !session || isSignedInWithLogin;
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
      <OpenLink
        key={code}
        code={code}
        onDone={async () => {
          setWelcome(isFirst);
          navigate('/', { replace: true });
          await begin();
        }}
      />
    );
  }
  if (!session) return setup ? <GetTheLink /> : <SignIn />;
  if (['/setup', '/sign-in'].includes(pathname)) return <Navigate to="/" replace />;
  return welcome ? <ConnectAgents onDone={() => setWelcome(false)} /> : null;
}
