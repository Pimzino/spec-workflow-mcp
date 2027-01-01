import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowTopRightOnSquareIcon, CheckIcon, ExclamationTriangleIcon, PlusIcon } from '@heroicons/react/24/outline';
import { useAuth } from '../../api/AuthProvider';
import { getJson } from '../../api/client';
import { cn } from '../../lib/cn';
import { LOGIN_HELP_URL } from '../../lib/links';
import { useTime } from '../../lib/time';
import { useNotifications } from '../../notifications/NotificationProvider';
import { Button, ButtonLink } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { Field, Input, Select, Textarea } from '../../ui/Field';
import { frame } from '../../ui/Panel';
import { ErrorState, SkeletonRows } from '../../ui/states';
import { Confirm, isGiven, type Proof, useWrongProof } from '../login/Confirm';
import { Problem, sendOnce, useProblem } from '../login/fields';
import { Ask, type Question } from './Ask';
import { Notice } from './CompanyLogin';
import { GroupRoles, type GroupRole } from './GroupRoles';
import { WhatRolesDo } from './RoleSelect';
import { TestSteps } from './TestSteps';

interface Saved {
  isOn: boolean;
  onQuickTunnel: boolean;
  settings?: { servers: string[]; account: string; roles: GroupRole[]; maxTries: number };
  certificate?: { name: string; until: string };
  /** Why it does not work right now. */
  problem?: Failure;
  server?: string;
  people: { people: number; tokens: number };
}

/** What can go wrong, in the order in which the server finds out, and the step that it belongs to. */
const STEPS = ['reach', 'certificate', 'account', 'read', 'lock'] as const;
const FAILURES = { down: 0, 'no-certificate': 1, untrusted: 1, expired: 1, 'wrong-name': 1, 'not-ad': 2, account: 2, unreadable: 3, 'other-domain': 3, 'locks-at-once': 4 } as const;
type Failure = keyof typeof FAILURES;
/** The most that any domain allows, as on the server. */
const MAX_TRIES = 4;

interface Tested {
  problem?: Failure;
  server?: string;
  issuer?: string;
  tested?: string;
  domain?: string;
  lock?: { threshold: number; tries: number; quietSeconds: number };
}

function Guide() {
  const { t } = useTranslation();
  return (
    <a href={`${LOGIN_HELP_URL}#active-directory`} target="_blank" rel="noopener noreferrer" className="touch inline-flex items-center gap-1.5 text-ink-2 underline underline-offset-4 hover:text-ink">
      {t('directory.guide')}
      <ArrowTopRightOnSquareIcon className="size-3.5" aria-hidden />
    </a>
  );
}

/** A certificate that was chosen just now, none, or the saved one. */
function Certificate({ saved, file, onChange }: { saved?: Saved['certificate']; file?: { name: string; content: string }; onChange: (file: { name: string; content: string }) => void }) {
  const { t } = useTranslation();
  const time = useTime();
  const input = useRef<HTMLInputElement>(null);
  const read = async (chosen: File) => onChange({ name: chosen.name, content: btoa(String.fromCharCode(...new Uint8Array(await chosen.slice(0, 20_000).arrayBuffer()))) });
  const name = file ? file.name : saved && t('directory.certificateUntil', { name: saved.name, date: time.date(saved.until) });
  return (
    <div role="group" aria-label={t('directory.certificate')}>
      <p className="mb-1.5 font-medium">{t('directory.certificate')}</p>
      <div className="flex flex-wrap items-center gap-3">
        <input ref={input} type="file" hidden accept=".pem,.crt,.cer" onChange={(e) => e.target.files?.[0] && void read(e.target.files[0])} />
        <Button onClick={() => input.current!.click()}>{t('directory.chooseFile')}</Button>
        <span className="min-w-0 wrap-anywhere">{name ? <bdi>{name}</bdi> : t('directory.noFile')}</span>
        {name && (
          <Button variant="danger-quiet" onClick={() => onChange({ name: '', content: '' })}>
            {t('people.remove')}
          </Button>
        )}
      </div>
      <p className="mt-1.5 text-sm text-ink-3">{t('directory.certificateHint')}</p>
    </div>
  );
}

/** Where the domain controllers are, and how this dashboard may ask them. Nothing is saved here. */
function ConnectionForm({ saved, isHidden, onDone }: { saved: Saved; isHidden: boolean; onDone: (tested: Tested) => void }) {
  const { t } = useTranslation();
  const problem = useProblem();
  const wrongProof = useWrongProof();
  const [proof, setProof] = useState<Proof>({});
  const [wrong, setWrong] = useState<string>();
  const [servers, setServers] = useState(saved.settings?.servers.join('\n') ?? '');
  const [account, setAccount] = useState(saved.settings?.account ?? '');
  const [secret, setSecret] = useState('');
  const [file, setFile] = useState<{ name: string; content: string }>();
  const [result, setResult] = useState<Tested>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const list = servers.split(/[\s,]+/).filter(Boolean);
  const isSaved = saved.settings?.account === account && saved.settings.servers.join() === list.join() && !file && saved.problem !== 'account';
  // An open tab is enough only for the connection that is on
  const asksProof = !saved.isOn || !isSaved || secret !== '';
  const change = (set: (value: string) => void) => (value: string) => {
    set(value);
    setResult(undefined);
  };
  const test = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await sendOnce('ad/settings/test', { servers: list, account: account.trim(), ...(secret && { secret }), ...(file && { certificate: file.content }), ...(asksProof && proof) });
    setBusy(false);
    setProof({});
    setWrong(res?.status === 401 ? wrongProof : undefined);
    setError(res?.ok || res?.status === 401 ? undefined : res?.status === 422 ? t('directory.badCertificate') : problem(res));
    setResult(res?.ok ? ((await res.json()) as Tested) : undefined);
  };
  const { lock } = result ?? {};
  const failed = result?.problem ? FAILURES[result.problem] : STEPS.length;
  const texts = { servers: list.join(', '), server: result?.server, issuer: result?.issuer ?? '?' };
  return (
    <form noValidate onSubmit={(e) => void test(e)} className="space-y-4">
      <Notice title={t('directory.agents')}>{t('directory.agentsHint')}</Notice>
      <div className={cn(frame, 'space-y-4 p-4')}>
        <Field label={t('directory.servers')} hint={t('directory.serversHint')}>
          {(props) => <Textarea {...props} rows={2} dir="ltr" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder={'dc1.corp.example\ndc2.corp.example'} value={servers} onChange={(e) => change(setServers)(e.target.value)} />}
        </Field>
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <Field label={t('directory.account')} hint={t('directory.accountHint')}>
            {(props) => <Input {...props} dir="ltr" autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="svc-specs@corp.example" value={account} onChange={(e) => change(setAccount)(e.target.value)} />}
          </Field>
          <Field label={t('directory.secret')} hint={t('directory.secretHint')}>
            {(props) => <Input {...props} type="password" name="service-password" autoComplete="off" data-1p-ignore dir={secret ? 'ltr' : undefined} maxLength={128} placeholder={isSaved ? t('company.secretSaved') : undefined} value={secret} onChange={(e) => change(setSecret)(e.target.value)} />}
          </Field>
        </div>
        <Certificate
          saved={saved.certificate}
          file={file}
          onChange={(next) => {
            setFile(next);
            setResult(undefined);
          }}
        />
      </div>
      {/* One password field at a time, for password managers */}
      {asksProof && !isHidden && (
        <div className="max-w-[22rem]">
          <Confirm hint={t('company.confirmHint')} error={wrong} proof={proof} onChange={setProof} />
        </div>
      )}
      <section aria-label={t('company.test')} className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-medium">{t('company.test')}</h3>
          <Button type="submit" variant={result?.tested ? 'secondary' : 'primary'} loading={busy} disabled={!list.length || !account.trim() || !(secret || isSaved) || (asksProof && !isGiven(proof))}>
            {t(result ? 'company.testAgain' : 'company.testNow')}
          </Button>
        </div>
        <Problem text={error} />
        <TestSteps
          steps={STEPS.map((step, i) => {
            if (!result || i > failed) return { text: t(`directory.step.${step}`) };
            if (i === failed) return { ok: false, text: t(`directory.bad.${result.problem}`, texts), help: t(`directory.help.${result.problem}`, texts) };
            if (step === 'lock' && lock) {
              return { ok: true, text: lock.threshold === 0 ? t('directory.ok.lockNever') : t('directory.ok.lock', { threshold: lock.threshold }), help: t('directory.ok.tries', { tries: lock.tries, minutes: Math.ceil(lock.quietSeconds / 60) }) };
            }
            return { ok: true, text: t(`directory.ok.${step}`, texts), help: step === 'read' && result.domain ? t('directory.ok.domain', { name: result.domain }) : undefined };
          })}
        />
      </section>
      <Guide />
      <div className="flex flex-wrap justify-end gap-2">
        <ButtonLink to="/settings/login">{t('ui.cancel')}</ButtonLink>
        <Button variant={result?.tested ? 'primary' : 'secondary'} disabled={!result?.tested} onClick={() => onDone(result!)}>
          {t('company.next')}
        </Button>
      </div>
    </form>
  );
}

/** Groups are saved by their fixed ID, so somebody has to find them first. */
function FindGroup({ tested, taken, onAdd }: { tested?: string; taken: GroupRole[]; onAdd: (group: GroupRole) => void }) {
  const { t } = useTranslation();
  const problem = useProblem();
  const [name, setName] = useState('');
  const [found, setFound] = useState<GroupRole[]>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const find = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await sendOnce('ad/settings/groups', { name, tested });
    setBusy(false);
    setError(res?.ok ? undefined : problem(res));
    setFound(res?.ok ? ((await res.json()) as GroupRole[]).filter(({ group }) => !taken.some((other) => other.group === group)) : undefined);
  };
  return (
    <form noValidate onSubmit={(e) => void find(e)} className="space-y-4">
      <Field label={t('directory.findGroup')} hint={t('directory.findGroupHint')}>
        {(props) => (
          <span className="flex gap-2">
            <Input {...props} autoFocus dir="auto" autoComplete="off" spellCheck={false} maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
            <Button type="submit" loading={busy} disabled={!name.trim()}>
              {t('directory.find')}
            </Button>
          </span>
        )}
      </Field>
      <Problem text={error} />
      <div aria-live="polite">
        {found?.length === 0 && <p>{t('directory.nothingFound')}</p>}
        {found && found.length > 0 && (
          <ul className={cn(frame, 'max-h-72 overflow-y-auto')}>
            {found.map((group) => (
              <li key={group.group} className="border-b border-line last:border-b-0">
                <button type="button" onClick={() => onAdd({ ...group, role: 'viewer' })} className="touch flex w-full items-center gap-3 px-4 py-2 text-start wrap-anywhere hover:bg-hover">
                  <PlusIcon className="size-4 shrink-0 text-ink-3" aria-hidden />
                  <span className="min-w-0">
                    <bdi className="block font-medium">{group.name}</bdi>
                    <bdi className="block text-xs text-ink-3">{group.path}</bdi>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </form>
  );
}

type Result = { problem?: 'unknown' | 'disabled' | 'expired' | 'locked' | 'blocked' | 'no-group' | 'own-rule' | 'unreadable'; name?: string; match?: GroupRole };
const bold = { b: <bdi className="font-medium" /> };

function TryPerson({ tested, roles }: { tested?: string; roles: GroupRole[] }) {
  const { t } = useTranslation();
  const problem = useProblem();
  const [username, setUsername] = useState('');
  const [result, setResult] = useState<Result>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  // What counted for other groups may be wrong now
  useEffect(() => setResult(undefined), [roles]);
  const check = async () => {
    if (/[@\\]/.test(username)) return setError(t('directory.usernameHint'));
    setBusy(true);
    const res = await sendOnce('ad/settings/person', { username: username.trim(), tested, roles: roles.map(({ group, role }) => ({ group, role })) });
    setBusy(false);
    setError(res?.ok ? undefined : problem(res));
    setResult(res?.ok ? ((await res.json()) as Result) : undefined);
  };
  const Icon = result?.problem ? ExclamationTriangleIcon : CheckIcon;
  return (
    <section aria-label={t('directory.try')} className="space-y-2">
      <h3 className="font-medium">{t('directory.try')}</h3>
      <div className={cn(frame, 'space-y-3 p-4')}>
        <Field label={t('directory.username')}>
          {(props) => (
            <span className="flex gap-2">
              <Input
                {...props}
                dir="ltr"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={100}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  // Not the form around it, which would save
                  e.preventDefault();
                  if (username.trim()) void check();
                }}
              />
              <Button loading={busy} disabled={!username.trim()} onClick={() => void check()}>
                {t('directory.check')}
              </Button>
            </span>
          )}
        </Field>
        <div aria-live="polite" className="empty:hidden">
          <Problem text={error} />
          {result && (
            <p className="flex items-start gap-2">
              <Icon className={cn('mt-0.5 size-4 shrink-0', result.problem ? 'text-bad' : 'text-ok')} aria-hidden />
              <span className="min-w-0 wrap-anywhere">
                <Trans
                  i18nKey={result.problem === 'unreadable' ? 'directory.bad.unreadable' : result.problem ? `directory.tried.${result.problem}` : 'company.triedIn'}
                  values={{ name: result.name, ...(result.match && { role: t(`people.roles.${result.match.role}.name`), group: roles.find(({ group }) => group === result.match!.group)?.name }) }}
                  components={bold}
                />
              </span>
            </p>
          )}
        </div>
      </div>
      <p className="text-sm text-ink-3">{t('directory.tryHint')}</p>
    </section>
  );
}

/** Who gets in. This saves, also a connection that was tested before. */
function RolesForm({ saved, tested, onBack, onDone, onTurnOff }: { saved: Saved; tested?: Tested; onBack: () => void; onDone: () => Promise<void>; onTurnOff: () => void }) {
  const { t } = useTranslation();
  const problem = useProblem();
  const wrongProof = useWrongProof();
  const most = tested?.lock?.tries ?? MAX_TRIES;
  const [roles, setRoles] = useState<GroupRole[]>(saved.settings?.roles ?? []);
  const [maxTries, setMaxTries] = useState(Math.min(most, saved.settings?.maxTries ?? most));
  const [adding, setAdding] = useState(false);
  const [proof, setProof] = useState<Proof>({});
  const [errors, setErrors] = useState<{ proof?: string; other?: string }>({});
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!isGiven(proof)) {
      setErrors({ proof: t('login.empty') });
      return form.current?.querySelector<HTMLElement>('input[type=password]')?.focus();
    }
    setBusy(true);
    const res = await sendOnce('ad/settings', { roles, maxTries, tested: tested?.tested, ...proof }, 'PUT');
    setBusy(false);
    if (res?.ok) return onDone();
    setErrors(res?.status === 401 ? { proof: wrongProof } : { other: problem(res) });
    if (proof.confirmation) setProof({});
  };
  return (
    <div>
      <form ref={form} noValidate onSubmit={(e) => void save(e)} className="space-y-6">
        <div className="space-y-2">
          <GroupRoles roles={roles} onChange={setRoles} onAdd={() => setAdding(true)} intro={t('directory.rolesIntro')} none={t('directory.noGroups')} column={t('directory.column')} />
          <p className="text-sm text-ink-3">{t('directory.rename')}</p>
        </div>
        <WhatRolesDo />
        <TryPerson tested={tested?.tested} roles={roles} />
        <div className="max-w-[22rem] space-y-6">
          <Field label={t('directory.tries')} hint={t('directory.triesHint')}>
            {(props) => (
              <Select {...props} value={maxTries} onChange={(e) => setMaxTries(Number(e.target.value))}>
                {Array.from({ length: most }, (_, i) => (
                  <option key={i}>{most - i}</option>
                ))}
              </Select>
            )}
          </Field>
          <Confirm hint={t('company.confirmHint')} error={errors.proof} proof={proof} onChange={setProof} />
        </div>
        <Problem text={errors.other} />
        <Guide />
        <div className="flex flex-wrap items-center justify-end gap-2">
          {saved.isOn && (
            <Button variant="danger-quiet" className="me-auto" onClick={onTurnOff}>
              {t('company.turnOff')}
            </Button>
          )}
          <Button onClick={onBack}>{t(saved.isOn ? 'company.toConnection' : 'company.goBack')}</Button>
          <Button type="submit" variant="primary" loading={busy} disabled={roles.length === 0}>
            {t(saved.isOn ? 'ui.save' : 'directory.turnOn')}
          </Button>
        </div>
      </form>
      <Dialog open={adding} onClose={() => setAdding(false)} title={t('groups.add')}>
        {adding && (
          <FindGroup
            tested={tested?.tested}
            taken={roles}
            onAdd={(group) => {
              setRoles([...roles, group]);
              setAdding(false);
            }}
          />
        )}
      </Dialog>
    </div>
  );
}

/** Signing in with the Windows domain of a company: the connection first, then who gets in. */
export function ActiveDirectory() {
  const { t } = useTranslation();
  const { toast } = useNotifications();
  const { reload } = useAuth();
  const navigate = useNavigate();
  const [saved, setSaved] = useState<Saved>();
  const [error, setError] = useState<string>();
  /** Set when the groups are next. Empty for the connection that is on. */
  const [tested, setTested] = useState<Tested>();
  const [question, setQuestion] = useState<Question | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const go = (next?: Tested) => {
    setTested(next);
    // The button that was pressed is gone
    heading.current?.focus();
  };
  const load = useCallback(
    () =>
      getJson<Saved>('/api/auth/ad/settings').then(
        (found) => {
          setSaved(found);
          setError(undefined);
          if (found.isOn) setTested({});
        },
        (reason) => setError(String(reason)),
      ),
    [],
  );
  useEffect(() => void load(), [load]);
  const done = async (message: string) => {
    toast({ tone: 'success', message });
    navigate('/settings/login');
    await reload();
  };
  const turnOff = () =>
    setQuestion({
      title: t('directory.turnOffTitle'),
      body: t('company.turnOffBody', saved!.people),
      action: t('company.turnOff'),
      danger: true,
      asksProof: true,
      send: (proof) => sendOnce('ad/settings', proof, 'DELETE'),
    });
  return (
    <div className="space-y-4">
      <nav aria-label={t('prefs.section.login')} className="text-ink-2">
        <Link to="/settings/login" className="underline-offset-4 hover:text-ink hover:underline">
          {t('prefs.section.login')}
        </Link>{' '}
        / <span className="text-ink">{t('directory.title')}</span>
      </nav>
      <div>
        <h2 ref={heading} tabIndex={-1} className="text-lg font-medium outline-none">
          {t(tested && !saved?.onQuickTunnel ? 'company.titleRoles' : 'directory.titleConnect')}
        </h2>
        {!tested && <p className="mt-0.5 max-w-[32rem] text-ink-2">{t('directory.intro')}</p>}
      </div>
      {error && <ErrorState title={t('ui.loadFailed')} detail={error} onRetry={() => void load()} />}
      {!saved && !error && <SkeletonRows rows={2} />}
      {saved?.onQuickTunnel && (
        <Notice title={t('directory.quickTunnel')}>
          <Trans i18nKey="directory.quickTunnelHint" components={{ code: <code className="font-mono text-sm" /> }} />
          <Guide />
        </Notice>
      )}
      {saved?.problem && <Notice title={t('directory.broken')}>{t(`directory.bad.${saved.problem}`, { server: saved.server })}{saved.problem === 'account' && `. ${t('directory.brokenAccount')}`}</Notice>}
      {saved && !saved.onQuickTunnel && (
        <>
          {/* Stays, so that going back loses nothing */}
          <div hidden={tested !== undefined}>
            <ConnectionForm saved={saved} isHidden={tested !== undefined} onDone={go} />
          </div>
          {tested && <RolesForm saved={saved} tested={tested} onBack={() => go()} onTurnOff={turnOff} onDone={() => done(t(saved.isOn ? 'company.saved' : 'directory.isOn'))} />}
        </>
      )}
      {/* Also when nobody can use it */}
      {saved?.isOn && (!tested || saved.onQuickTunnel) && (
        <Button variant="danger-quiet" onClick={turnOff}>
          {t('company.turnOff')}
        </Button>
      )}
      <Ask question={question} onClose={() => setQuestion(null)} onDone={() => done(t('directory.isOff'))} />
    </div>
  );
}
