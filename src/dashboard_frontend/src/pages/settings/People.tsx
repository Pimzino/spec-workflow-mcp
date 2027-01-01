import { useCallback, useEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { EllipsisHorizontalIcon, ExclamationTriangleIcon, PlusIcon } from '@heroicons/react/24/outline';
import { ROLES, useAuth, type Role } from '../../api/AuthProvider';
import { getJson } from '../../api/client';
import { isLocal } from '../../lib/address';
import { cn } from '../../lib/cn';
import { LOGIN_HELP_URL } from '../../lib/links';
import { useTime } from '../../lib/time';
import { useNotifications } from '../../notifications/NotificationProvider';
import { DataTable, FILL } from '../../table/DataTable';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { Field } from '../../ui/Field';
import { IconButton } from '../../ui/IconButton';
import { Menu } from '../../ui/Menu';
import { Facts, frame } from '../../ui/Panel';
import { ErrorState, SkeletonRows, WrappedCommand } from '../../ui/states';
import { Time } from '../../ui/Time';
import { ChangePassword } from '../login/ChangePassword';
import { Confirm, isGiven, type Proof, useWrongProof } from '../login/Confirm';
import { isUsername, NameField, Problem, sendOnce, UsernameField, useProblem } from '../login/fields';
import { Ask, type Question } from './Ask';
import { RoleSelect } from './RoleSelect';

interface Person {
  id: string;
  name: string;
  username: string;
  method: 'local' | 'sso';
  /** Without a role, somebody cannot get in. */
  role: Role | 'none' | 'blocked';
  roleByHand: boolean;
  isOld: boolean;
  lastSignInAt: string | null;
  hasPassword: boolean;
  linkExpiresAt: string | null;
}

const isRole = (role: Person['role']): role is Role => role !== 'none' && role !== 'blocked';

interface Invitation {
  name: string;
  url: string;
  expiresAt: string;
}

function LinkToSend({ link, heading }: { link: Invitation; heading: RefObject<HTMLHeadingElement | null> }) {
  const { t } = useTranslation();
  const time = useTime();
  const isHere = isLocal(new URL(link.url).hostname);
  const title = t(isHere ? 'people.linkLocalTitle' : 'people.sendLink', { name: link.name });
  return (
    <section aria-label={title} className="space-y-3 rounded-panel border border-line bg-paper p-4">
      <div>
        <h3 ref={heading} tabIndex={-1} className="flex items-start gap-2 font-medium wrap-anywhere outline-none">
          {isHere && <ExclamationTriangleIcon className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden />}
          {title}
        </h3>
        {isHere && (
          <p className="mb-2">
            <Trans i18nKey="people.linkLocal" components={{ a: <a href={LOGIN_HELP_URL} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4" /> }} />
          </p>
        )}
        <p className="text-ink-2">{t('people.linkHint', { time: time.absolute(link.expiresAt) })}</p>
      </div>
      <WrappedCommand text={link.url} what={t('people.link')} label={t('ui.copy')} />
    </section>
  );
}

  function AddPerson({ onDone, onClose }: { onDone: (res: Response) => Promise<void>; onClose: () => void }) {
    const { t } = useTranslation();
    const problem = useProblem();
    const [name, setName] = useState('');
    const [username, setUsername] = useState('');
    const [role, setRole] = useState<Role>('reviewer');
    const [proof, setProof] = useState<Proof>({});
    const wrongProof = useWrongProof();
    const [errors, setErrors] = useState<{ username?: string; proof?: string; other?: string }>({});
    const [busy, setBusy] = useState(false);
    const add = async (e: FormEvent) => {
      e.preventDefault();
      if (!isUsername(username)) return setErrors({ username: t('people.usernameHint') });
      setBusy(true);
      const res = await sendOnce('people', { name, username, role, ...proof });
      setBusy(false);
      if (res?.ok) return onDone(res);
      setErrors(res?.status === 409 ? { username: t('people.usernameTaken') } : res?.status === 401 ? { proof: wrongProof } : { other: problem(res) });
      if (proof.confirmation) setProof({});
    };
    return (
      <form noValidate onSubmit={(e) => void add(e)} className="space-y-4">
        <Problem text={errors.other} />
        <NameField value={name} onChange={setName} hint={t('people.nameHint')} />
        <UsernameField autoComplete="off" value={username} onChange={setUsername} hint={t('people.usernameHint')} error={errors.username} />
        <Field label={t('people.role')} hint={t(`people.roles.${role}.what`)}>
          {(props) => <RoleSelect {...props} role={role} onChange={setRole} />}
        </Field>
        <Confirm hint={t('people.ownPasswordHint')} error={errors.proof} proof={proof} onChange={setProof} />
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t('ui.cancel')}
          </Button>
          <Button type="submit" variant="primary" loading={busy} disabled={!name.trim() || !username || !isGiven(proof)}>
            {t('people.createLink')}
          </Button>
        </div>
      </form>
    );
  }

  /** Who may use this dashboard, and what they may do. */
  export function People() {
    const { t } = useTranslation();
    const { toast } = useNotifications();
    const problem = useProblem();
    const { session } = useAuth();
    const [people, setPeople] = useState<Person[]>();
    const [error, setError] = useState<string>();
    const [link, setLink] = useState<Invitation | null>(null);
    const [adding, setAdding] = useState(false);
    const [question, setQuestion] = useState<Question | null>(null);
    const [changing, setChanging] = useState(false);

    const load = useCallback(
      () =>
        getJson<Person[]>('/api/auth/people').then(
          (list) => {
            setPeople(list);
            setError(undefined);
          },
          (reason) => setError(String(reason)),
        ),
      [],
    );
    useEffect(() => void load(), [load]);
    const heading = useRef<HTMLHeadingElement>(null);
    // It is shown only once, so nobody should miss it. Here, because the dialog gives the focus back to its button first.
    useEffect(() => heading.current?.focus(), [link]);

    /** A new link is in the answer. Other changes only need the list again. */
    const done = async (res: Response, answered?: Question) => {
      const answer = (await res.json()) as Partial<Invitation>;
      setQuestion(null);
      setAdding(false);
      if (answer.url) setLink(answer as Invitation);
      answered?.onDone?.();
      await load();
    };
    const ask = async (next: Question) => {
      if (next.asksProof || next.danger) return setQuestion(next);
      const res = await next.send({});
      if (res?.ok) return done(res, next);
      toast({ tone: 'error', message: res?.status === 409 ? t('people.lastAdmin') : problem(res) });
      await load();
    };
    const path = ({ id }: Person) => `people/${encodeURIComponent(id)}`;
    const changeRole = (person: Person, role: Role): Promise<void> =>
      ask({
        ...(role === 'admin'
          ? { title: t('people.makeAdmin', { name: person.name }), body: t('people.roles.admin.what'), action: t('people.makeAdminAction') }
          : { title: t('people.demote', { name: person.name }), body: t(`people.roles.${role}.what`), action: t('people.demoteAction') }),
        asksProof: role !== 'viewer' || !isRole(person.role) || person.role === 'admin',
        send: (proof) => sendOnce(path(person), { role, ...proof }, 'PUT'),
        onDone: () =>
          toast({
            tone: 'success',
            message: t('people.roleChanged', { name: person.name, role: t(`people.roles.${role}.name`) }),
            ...(isRole(person.role) && { action: { label: t('ui.undo'), run: () => void changeRole({ ...person, role }, person.role as Role) } }),
          }),
      });
    const newLink = (person: Person) =>
      ask({
        title: t('people.linkFor', { name: person.name }),
        body: t(person.role === 'admin' ? 'people.linkForAdmin' : 'people.linkForOther'),
        action: t('people.createLink'),
        asksProof: true,
        send: (proof) => sendOnce(`${path(person)}/link`, proof),
      });
    const remove = (person: Person) =>
      ask({ title: t('people.removeTitle', { name: person.name }), body: t(person.method === 'sso' ? 'people.removeBodyCompany' : 'people.removeBody'), action: t('people.remove'), danger: true, asksProof: person.role === 'admin', send: (proof) => sendOnce(path(person), proof, 'DELETE') });
    /** Takes the blocked identity off the list, so the company login decides about this person again. */
    const allowAgain = (person: Person) =>
      ask({ title: t('people.allowTitle', { name: person.name }), body: t('people.allowBody'), action: t('people.allow'), asksProof: true, send: (proof) => sendOnce(`${path(person)}/allow`, proof) });
    const isMe = ({ id }: Person) => id === session!.id;
    const signsInWith = ({ method, isOld }: Person) => (method === 'local' ? t('login.password') : isOld || !session!.company ? t(isOld ? 'people.oldCompany' : 'company.title') : session!.company);
    const lastSignIn = ({ method, hasPassword, lastSignInAt, linkExpiresAt }: Person) =>
      hasPassword || method === 'sso' ? lastSignInAt ? <Time at={lastSignInAt} /> : '—' : t(linkExpiresAt ? 'people.linkOpen' : 'people.linkOld');
    const roleOf = (person: Person) => {
      const { name, role, roleByHand } = person;
      if (role === 'blocked' || (role === 'none' && !roleByHand)) {
        return (
          <>
            {t('people.noAccess')}
            <span className="block w-24 text-xs whitespace-normal text-ink-3 md:w-36">{t(role === 'blocked' ? 'people.blocked' : 'people.noGroup')}</span>
          </>
        );
      }
      if (isMe(person) || !roleByHand) return t(`people.roles.${role}.name`);
      return (
        <>
          <RoleSelect aria-label={t('people.roleOf', { name })} role={role} onChange={(next) => void changeRole(person, next)} />
          {role === 'none' && <span className="block w-24 text-xs whitespace-normal text-ink-3 md:w-36">{t('people.waiting')}</span>}
        </>
      );
    };

    return (
      <>
      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-[32rem]">
            <h2 className="text-lg font-medium">{t('prefs.section.people')}</h2>
            <p className="mt-0.5 text-ink-2">{t('people.intro')}</p>
          </div>
          <Button variant="primary" icon={<PlusIcon className="size-4" />} onClick={() => setAdding(true)}>
            {t('people.add')}
          </Button>
        </div>
        {link && <LinkToSend link={link} heading={heading} />}
        {error && <ErrorState title={t('ui.loadFailed')} detail={error} onRetry={() => void load()} />}
        {!people && !error && <SkeletonRows rows={2} />}
        {people && (
          <DataTable
            label={t('prefs.section.people')}
            rows={people}
            rowId={(person) => person.id}
            columns={[
              {
                id: 'name',
                header: t('people.name'),
                phone: true,
                className: cn(FILL, 'min-w-24'),
                cell: (person) => (
                  <span className="block py-1.5">
                    <span className="block truncate max-md:whitespace-normal">
                      <bdi className="font-medium">{person.name}</bdi> {isMe(person) && <span className="text-ink-3">{t('people.you')}</span>}
                    </span>
                    <bdi dir="ltr" className="text-xs text-ink-3">{person.username}</bdi>
                    <span className="block text-xs text-ink-3 max-md:whitespace-normal md:hidden">{signsInWith(person)} · {lastSignIn(person)}</span>
                  </span>
                ),
              },
              {
                id: 'role',
                header: t('people.role'),
                phone: true,
                cell: roleOf,
              },
              { id: 'method', header: t('people.signsInWith'), className: 'max-w-48 truncate text-ink-2', cell: (person) => <bdi>{signsInWith(person)}</bdi> },
              { id: 'last', header: t('people.lastSignIn'), className: 'whitespace-nowrap text-ink-2', cell: lastSignIn },
              {
                id: 'menu',
                header: t('table.actions'),
                align: 'end',
                phone: true,
                cell: (person) => !(isMe(person) && person.method === 'sso') && (
                  <Menu
                    label={person.name}
                    placement="bottom-end"
                    trigger={(props) => (
                      <IconButton {...props} label={t('table.actionsFor', { name: person.name })}>
                        <EllipsisHorizontalIcon />
                      </IconButton>
                    )}
                    items={
                      person.role === 'blocked'
                        ? [{ id: 'allow', label: t('people.allow'), onSelect: () => void allowAgain(person) }]
                        : person.method === 'sso'
                        ? [{ id: 'remove', label: t('people.remove'), danger: true, onSelect: () => void remove(person) }]
                        : isMe(person)
                        ? [{ id: 'password', label: t('login.change'), onSelect: () => setChanging(true) }]
                        : [
                            { id: 'link', label: t(person.hasPassword ? 'people.newPasswordLink' : 'people.newLink'), onSelect: () => void newLink(person) },
                            { id: 'remove', label: t('people.remove'), danger: true, onSelect: () => void remove(person) },
                          ]
                    }
                  />
                ),
              },
            ]}
          />
        )}
        <section className={cn(frame, 'px-4 py-3')}>
          <h3 className="mb-2 font-medium">{t('people.rolesTitle')}</h3>
          <Facts items={ROLES.map((role) => ({ label: t(`people.roles.${role}.name`), value: t(`people.roles.${role}.what`) }))} />
        </section>
      </div>
      <Dialog open={adding} onClose={() => setAdding(false)} title={t('people.add')}>
        {adding && <AddPerson onDone={done} onClose={() => setAdding(false)} />}
      </Dialog>
      <Ask question={question} onClose={() => setQuestion(null)} onDone={done} />
      <ChangePassword open={changing} onClose={() => setChanging(false)} />
    </>
  );
}
