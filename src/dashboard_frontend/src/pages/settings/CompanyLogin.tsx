import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowTopRightOnSquareIcon, CheckIcon, ExclamationTriangleIcon, PlusIcon } from '@heroicons/react/24/outline';
import { useAuth } from '../../api/AuthProvider';
import { getJson } from '../../api/client';
import { cn } from '../../lib/cn';
import { LOGIN_HELP_URL } from '../../lib/links';
import { useNotifications } from '../../notifications/NotificationProvider';
import { Button, ButtonLink } from '../../ui/Button';
import { Field, Input, Select } from '../../ui/Field';
import { frame } from '../../ui/Panel';
import { ErrorState, SkeletonRows, WrappedCommand } from '../../ui/states';
import { Confirm, isGiven, type Proof, useCompanyWindow, useWrongProof } from '../login/Confirm';
import { Problem, sendOnce, useProblem } from '../login/fields';
import { Ask, type Question } from './Ask';
import { GroupRoles, type GroupRole } from './GroupRoles';
import { WhatRolesDo } from './RoleSelect';
import { TestSteps } from './TestSteps';

/** The same as in providers.ts on the server. */
const PROVIDERS = {
  entra: { name: 'Microsoft Entra ID', issuer: 'https://login.microsoftonline.com/TENANT-ID/v2.0', claim: 'roles' },
  okta: { name: 'Okta', issuer: 'https://acme.okta.com', claim: 'groups' },
  keycloak: { name: 'Keycloak', issuer: 'https://login.example.com/realms/acme', claim: 'groups' },
  google: { name: 'Google Workspace', issuer: 'https://accounts.google.com' },
} as const;
type Kind = keyof typeof PROVIDERS;
const KINDS = Object.keys(PROVIDERS) as Kind[];

interface Connection {
  kind: Kind;
  issuer: string;
  clientId: string;
  name: string;
  claim?: string;
  domain?: string;
}

interface Saved {
  /** Missing without a fixed address. */
  redirectUri?: string;
  /** The address that the provider still knows, when the dashboard has another one now. */
  movedFrom?: string;
  isOn: boolean;
  settings?: Connection & { roles: GroupRole[] };
  people: { people: number; tokens: number };
}

/** What came back when this admin signed in to try it. */
interface Tried {
  problem?: string;
  name?: string;
  groups?: string[];
  knowsTime?: boolean;
  byHand: boolean;
  match?: GroupRole;
}

function Help({ kind }: { kind: Kind }) {
  const { t } = useTranslation();
  const { name } = PROVIDERS[kind];
  return (
    <a href={`${LOGIN_HELP_URL}#${name.toLowerCase().replaceAll(' ', '-')}`} target="_blank" rel="noopener noreferrer" className="touch inline-flex items-center gap-1.5 text-ink-2 underline underline-offset-4 hover:text-ink">
      {t('company.help', { name })}
      <ArrowTopRightOnSquareIcon className="size-3.5" aria-hidden />
    </a>
  );
}

const bold = { b: <bdi className="font-medium" /> };
const code = { code: <code className="font-mono text-sm" /> };

export function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className={cn(frame, 'flex items-start gap-2.5 px-4 py-3')}>
      <ExclamationTriangleIcon className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden />
      <div className="min-w-0">
        <p className="font-medium">{title}</p>
        <div className="mt-1 text-ink-2">{children}</div>
      </div>
    </div>
  );
}

/** What the groups are about: a connection that was tested just now, or the saved one. */
interface Chosen {
  kind: Kind;
  claim?: string;
  tested?: string;
}

const CHECKS = ['down', 'issuer', 'unsuitable'] as const;

/** Where the provider is, and how it knows this dashboard. Nothing is saved here. */
function ConnectionForm({ saved, isHidden, onDone }: { saved: Saved; isHidden: boolean; onDone: (chosen: Chosen) => void }) {
  const { t } = useTranslation();
  const problem = useProblem();
  const [connection, setConnection] = useState<Connection>(saved.settings ?? { kind: 'entra', issuer: '', clientId: '', name: '', claim: PROVIDERS.entra.claim });
  const [secret, setSecret] = useState('');
  const [result, setResult] = useState<{ problem?: string; tested?: string }>();
  const wrongProof = useWrongProof();
  const [proof, setProof] = useState<Proof>({});
  const [wrong, setWrong] = useState<string>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const { kind, issuer, clientId, name, claim = '', domain = '' } = connection;
  const isGoogle = kind === 'google';
  const hasSecret = saved.settings?.issuer === issuer && saved.settings.clientId === clientId;
  // An open tab is enough only for the provider that is on
  const asksProof = !saved.isOn || saved.settings!.issuer !== issuer;
  const change = (next: Partial<Connection>) => {
    setConnection({ ...connection, ...next });
    setResult(undefined);
  };
  const choose = (next: Kind) => {
    setSecret('');
    const provider = PROVIDERS[next];
    change({ kind: next, issuer: next === 'google' ? provider.issuer : '', clientId: '', claim: 'claim' in provider ? provider.claim : undefined, domain: undefined });
  };
  const test = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await sendOnce('sso/settings/test', { kind, issuer, clientId, name, ...(secret && { secret }), ...(isGoogle ? { domain } : { claim }), ...(asksProof && proof) });
    setBusy(false);
    setWrong(res?.status === 401 ? wrongProof : undefined);
    setError(res?.ok || res?.status === 401 ? undefined : res?.status === 409 ? t('company.otherKind') : problem(res));
    setProof({});
    setResult(res?.ok ? ((await res.json()) as { problem?: string; tested?: string }) : undefined);
  };
  const text = (value: string, set: (value: string) => void, placeholder?: string) => (props: object) => (
    <Input {...props} dir="ltr" autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder={placeholder} value={value} onChange={(e) => set(e.target.value)} />
  );
  const failed = CHECKS.findIndex((check) => check === result?.problem);
  const isReady = issuer && clientId && name.trim() && (secret || hasSecret) && (isGoogle ? domain : claim) && (!asksProof || isGiven(proof));
  return (
    <form noValidate onSubmit={(e) => void test(e)} className="space-y-4">
      <div className={cn(frame, 'space-y-4 p-4')}>
        <Field label={t('company.provider')}>
          {(props) => (
            <Select {...props} value={kind} onChange={(e) => choose(KINDS.find((id) => id === e.target.value)!)}>
              {KINDS.map((id) => (
                <option key={id} value={id}>
                  {PROVIDERS[id].name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Help kind={kind} />
        <div>
          <p className="mb-1.5 font-medium">{t('company.redirect')}</p>
          <WrappedCommand text={saved.redirectUri!} what={t('company.redirect')} />
          <p className="mt-1.5 text-sm text-ink-3">{t('company.redirectHint')}</p>
        </div>
        {!isGoogle && (
          <Field label={t('company.issuer')} hint={t(kind === 'entra' ? 'company.issuerEntra' : 'company.issuerHint')} error={result?.problem === 'issuer' ? t('company.checks.issuer.bad') : undefined}>
            {text(issuer, (value) => change({ issuer: value }), PROVIDERS[kind].issuer)}
          </Field>
        )}
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <Field label={t('company.clientId')} hint={kind === 'entra' ? t('company.clientIdEntra') : undefined}>{text(clientId, (value) => change({ clientId: value }))}</Field>
          <Field label={t('company.secret')} hint={t(kind === 'entra' ? 'company.secretEntra' : 'company.secretHint')}>
            {(props) => (
              <Input {...props} type="password" name="client-secret" autoComplete="off" data-1p-ignore dir={secret ? 'ltr' : undefined} maxLength={1000} placeholder={hasSecret ? t('company.secretSaved') : undefined} value={secret} onChange={(e) => {
                setSecret(e.target.value);
                setResult(undefined);
              }} />
            )}
          </Field>
          <Field label={t('company.name')} hint={t('company.nameHint')}>
            {(props) => <Input {...props} dir="auto" autoComplete="off" maxLength={60} placeholder="Acme" value={name} onChange={(e) => change({ name: e.target.value })} />}
          </Field>
          {isGoogle ? (
            <Field label={t('company.domain')} hint={t('company.domainHint')}>{text(domain, (value) => change({ domain: value }), 'example.com')}</Field>
          ) : (
            <Field label={t('company.claim')} hint={t(kind === 'entra' ? 'company.claimEntra' : 'company.claimHint')}>{text(claim, (value) => change({ claim: value }))}</Field>
          )}
        </div>
      </div>
      {isGoogle && <Notice title={t('company.google')}>{t('company.googleHint')}</Notice>}
      {/* One password field at a time, for password managers */}
      {asksProof && !isHidden && (
        <div className="max-w-[22rem]">
          <Confirm hint={t('company.confirmHint')} error={wrong} proof={proof} onChange={setProof} />
        </div>
      )}
      <section aria-label={t('company.test')} className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-medium">{t('company.test')}</h3>
          <Button type="submit" variant={result?.tested ? 'secondary' : 'primary'} loading={busy} disabled={!isReady}>
            {t(result ? 'company.testAgain' : 'company.testNow')}
          </Button>
        </div>
        <Problem text={error} />
        <TestSteps
          steps={[
            ...CHECKS.map((check, i) => {
              const ok = !result ? undefined : failed === -1 || i < failed ? true : i === failed ? false : undefined;
              // Google has one address, which nobody types
              const help = check === 'issuer' ? kind !== 'google' && `company.checks.issuer.help.${kind}` : `company.checks.${check}.help`;
              return { ok, text: t(`company.checks.${check}.${ok === false ? 'bad' : 'ok'}`), help: ok === false && help ? t(help) : undefined };
            }),
            { text: t('company.checks.secret') },
          ]}
        />
      </section>
      <div className="flex flex-wrap justify-end gap-2">
        <ButtonLink to="/settings/login">{t('ui.cancel')}</ButtonLink>
        <Button variant={result?.tested ? 'primary' : 'secondary'} disabled={!result?.tested} onClick={() => onDone({ kind, claim, tested: result!.tested })}>
          {t('company.next')}
        </Button>
      </div>
    </form>
  );
}

function Try({ roles, chosen: { claim, tested }, onAdd }: { roles: GroupRole[]; chosen: Chosen; onAdd: (group: string) => void }) {
  const { t } = useTranslation();
  const [count, setCount] = useState(0);
  const [tried, setTried] = useState<Tried>();
  const open = useCompanyWindow(tested ? `test?tested=${tested}` : 'test', () => setCount((before) => before + 1));
  const asked = JSON.stringify(roles.filter(({ group }) => group.trim()));
  useEffect(() => {
    // The server decides which role counts, also while the groups on this page change
    if (count) void sendOnce('sso/settings/tried', { roles: JSON.parse(asked) as GroupRole[] }).then(async (res) => setTried(res?.ok ? ((await res.json()) as Tried) : undefined));
  }, [count, asked]);
  const Icon = tried?.problem || (!tried?.match && !tried?.byHand) ? ExclamationTriangleIcon : CheckIcon;
  const more = tried?.groups?.filter((name) => !roles.some(({ group }) => group === name)) ?? [];
  return (
    <section aria-label={t('company.try')} className="space-y-2">
      <h3 className="font-medium">{t('company.try')}</h3>
      <div className={cn(frame, 'space-y-3 p-4')}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="min-w-0 flex-1 basis-64 text-ink-2">{t('company.tryHint')}</p>
          <Button icon={<ArrowTopRightOnSquareIcon className="size-4" />} onClick={open}>
            {t('company.tryNow')}
          </Button>
        </div>
        <div aria-live="polite" className="space-y-3 empty:mt-0">
          {tried && (
            <p className="flex items-start gap-2">
              <Icon className={cn('mt-0.5 size-4 shrink-0', Icon === CheckIcon ? 'text-ok' : 'text-bad')} aria-hidden />
              <span className="min-w-0 wrap-anywhere">
                {tried.problem ? (
                  t(`company.problem.${tried.problem}`)
                ) : tried.byHand ? (
                  <Trans i18nKey="company.triedByHand" values={{ name: tried.name }} components={bold} />
                ) : tried.match ? (
                  <Trans i18nKey="company.triedIn" values={{ name: tried.name, role: t(`people.roles.${tried.match.role}.name`), group: tried.match.group }} components={bold} />
                ) : (
                  <Trans i18nKey="company.triedOut" values={{ name: tried.name }} components={bold} />
                )}
              </span>
            </p>
          )}
          {tried && !tried.problem && !tried.byHand && tried.groups?.length === 0 && <p>{t('company.noGroups', { claim })}</p>}
          {more.length > 0 && (
            <div>
              <p className="mb-1.5 text-ink-2">{t('company.yourGroups')}</p>
              <ul className="flex flex-wrap gap-1.5">
                {more.map((group) => (
                  <li key={group} className="max-w-full">
                    <Button size="sm" icon={<PlusIcon className="size-3.5 shrink-0" />} onClick={() => onAdd(group)} className="max-w-full">
                      <bdi className="truncate">{group}</bdi>
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {tried?.knowsTime === false && <Notice title={t('company.noTime')}>{t('company.noTimeHint')}</Notice>}
        </div>
      </div>
    </section>
  );
}

/** Who gets in. This saves, also a connection that was tested before. */
function RolesForm({ saved, chosen, roles, setRoles, onBack, onDone, onTurnOff }: { saved: Saved; chosen: Chosen; roles: GroupRole[]; setRoles: (roles: GroupRole[]) => void; onBack: () => void; onDone: () => Promise<void>; onTurnOff: () => void }) {
  const { t } = useTranslation();
  const problem = useProblem();
  const wrongProof = useWrongProof();
  const [proof, setProof] = useState<Proof>({});
  const [errors, setErrors] = useState<{ proof?: string; other?: string }>({});
  const [busy, setBusy] = useState(false);
  const { session } = useAuth();
  const isGoogle = chosen.kind === 'google';
  const form = useRef<HTMLFormElement>(null);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!isGiven(proof)) {
      setErrors({ proof: t(session!.method === 'sso' ? 'company.confirm' : 'login.empty', { name: session!.company }) });
      return form.current?.querySelector<HTMLElement>('input[type=password]')?.focus();
    }
    setBusy(true);
    const res = await sendOnce('sso/settings', { roles: isGoogle ? [] : roles.map(({ group, role }) => ({ group: group.trim(), role })), tested: chosen.tested, ...proof }, 'PUT');
    setBusy(false);
    if (res?.ok) return onDone();
    setErrors(res?.status === 401 ? { proof: wrongProof } : { other: problem(res) });
    if (proof.confirmation) setProof({});
  };
  const isReady = isGoogle || (roles.length > 0 && roles.every(({ group }) => group.trim()));
  return (
    <form ref={form} noValidate onSubmit={(e) => void save(e)} className="space-y-6">
      {isGoogle ? (
        <Notice title={t('company.google')}>{t('company.googleHint')}</Notice>
      ) : (
        <div className="space-y-2">
          <GroupRoles roles={roles} onChange={setRoles} intro={t('groups.intro')} none={t('groups.none')} column={t('groups.column')} />
          <p className="text-sm text-ink-3">{t(`groups.hint.${chosen.kind === 'entra' && chosen.claim === 'groups' ? 'entraIds' : chosen.kind}`)}</p>
          <WhatRolesDo />
        </div>
      )}
      <Try roles={roles} chosen={chosen} onAdd={(group) => setRoles([...roles.filter((entry) => entry.group.trim()), { group, role: 'viewer' }])} />
      <div className="max-w-[22rem]">
        <Confirm hint={t('company.confirmHint')} error={errors.proof} proof={proof} onChange={setProof} />
      </div>
      <Problem text={errors.other} />
      <Help kind={chosen.kind} />
      <div className="flex flex-wrap items-center justify-end gap-2">
        {saved.isOn && (
          <Button variant="danger-quiet" className="me-auto" onClick={onTurnOff}>
            {t('company.turnOff')}
          </Button>
        )}
        <Button onClick={onBack}>{t(saved.isOn ? 'company.toConnection' : 'company.goBack')}</Button>
        <Button type="submit" variant="primary" loading={busy} disabled={!isReady}>
          {t(saved.isOn ? 'ui.save' : 'company.turnOn')}
        </Button>
      </div>
    </form>
  );
}

/** Single sign-on with the provider of a company: the connection first, then who gets in. */
export function CompanyLogin() {
  const { t } = useTranslation();
  const { toast } = useNotifications();
  const { reload } = useAuth();
  const navigate = useNavigate();
  const [saved, setSaved] = useState<Saved>();
  const [error, setError] = useState<string>();
  /** Set when the groups are next. */
  const [chosen, setChosen] = useState<Chosen>();
  const [roles, setRoles] = useState<GroupRole[]>([]);
  const [question, setQuestion] = useState<Question | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const go = (next?: Chosen) => {
    setChosen(next);
    // The button that was pressed is gone
    heading.current?.focus();
  };
  const load = useCallback(
    () =>
      getJson<Saved>(`/api/auth/sso/settings?at=${encodeURIComponent(location.origin)}`).then(
        (found) => {
          setSaved(found);
          setError(undefined);
          setRoles(found.settings?.roles ?? []);
          if (found.isOn && !found.movedFrom) setChosen({ kind: found.settings!.kind, claim: found.settings!.claim });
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
  const address = saved?.redirectUri && new URL(saved.redirectUri).origin;
  const turnOff = () =>
    setQuestion({
      title: t('company.turnOffTitle'),
      body: t('company.turnOffBody', saved!.people),
      action: t('company.turnOff'),
      danger: true,
      asksProof: true,
      send: (proof) => sendOnce('sso/settings', proof, 'DELETE'),
    });
  return (
    <div className="space-y-4">
      <nav aria-label={t('prefs.section.login')} className="text-ink-2">
        <Link to="/settings/login" className="underline-offset-4 hover:text-ink hover:underline">
          {t('prefs.section.login')}
        </Link>{' '}
        / <span className="text-ink">{t('company.title')}</span>
      </nav>
      <div>
        <h2 ref={heading} tabIndex={-1} className="text-lg font-medium outline-none">{t(chosen ? 'company.titleRoles' : 'company.titleConnect')}</h2>
        {!chosen && <p className="mt-0.5 max-w-[32rem] text-ink-2">{t('company.intro')}</p>}
      </div>
      {error && <ErrorState title={t('ui.loadFailed')} detail={error} onRetry={() => void load()} />}
      {!saved && !error && <SkeletonRows rows={2} />}
      {saved && !saved.redirectUri && (
        <Notice title={t('company.noAddress')}>
          <Trans i18nKey="company.noAddressHint" components={code} />
        </Notice>
      )}
      {saved?.redirectUri && saved.movedFrom && <Notice title={t('company.moved')}>{t('company.movedHint', { before: saved.movedFrom })}</Notice>}
      {address && address !== location.origin && (
        <Notice title={t('company.elsewhere')}>
          {t('company.elsewhereHint')}{' '}
          <a href={`${address}/settings/login/company`} dir="ltr" className="text-ink underline underline-offset-4">
            {address}
          </a>
        </Notice>
      )}
      {saved && address === location.origin && (
        <>
          {/* Stays, so that going back loses nothing */}
          <div hidden={chosen !== undefined}>
            <ConnectionForm saved={saved} isHidden={chosen !== undefined} onDone={go} />
          </div>
          {chosen && <RolesForm saved={saved} chosen={chosen} roles={roles} setRoles={setRoles} onBack={() => go()} onTurnOff={turnOff} onDone={() => done(t(saved.isOn ? 'company.saved' : 'company.isOn'))} />}
        </>
      )}
      {/* Also without an address or an answer of the provider */}
      {saved?.isOn && !chosen && (
        <Button variant="danger-quiet" onClick={turnOff}>
          {t('company.turnOff')}
        </Button>
      )}
      <Ask question={question} onClose={() => setQuestion(null)} onDone={() => done(t('company.isOff'))} />
    </div>
  );
}
