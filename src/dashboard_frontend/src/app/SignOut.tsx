import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRightStartOnRectangleIcon, UserIcon } from '@heroicons/react/24/outline';
import { useAuth } from '../api/AuthProvider';
import { send } from '../api/client';
import { keepAsking, mayLeave } from '../lib/unsaved';
import { ChangePassword } from '../pages/login/ChangePassword';
import { Problem } from '../pages/login/fields';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Menu } from '../ui/Menu';

function useSignOut() {
  const { t } = useTranslation();
  const { reload } = useAuth();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const signOut = async () => {
    if (!(await mayLeave())) return;
    setBusy(true);
    const { ok, status } = await send('POST', '/api/auth/sign-out');
    setBusy(false);
    setFailed(!ok);
    if (!ok) keepAsking();
    // The person has just said that unsaved text may go. 409 is a dashboard without a login by now.
    // After other failures, the question who is signed in would fail too, and replace this page
    if (ok || status === 409) await reload(ok);
  };
  // Not a toast: the page without a project has none, and somebody may be about to leave this computer
  const problem = (
    <Dialog open={failed} onClose={() => setFailed(false)} title={t('login.signOut')} footer={<Button variant="primary" loading={busy} onClick={() => void signOut()}>{t('login.signOut')}</Button>}>
      <Problem text={t('login.failed')} />
    </Dialog>
  );
  return { signOut, problem };
}

export function SignOut({ className }: { className: string }) {
  const { t } = useTranslation();
  const { signOut, problem } = useSignOut();
  return (
    <>
      <button type="button" className={className} onClick={() => void signOut()}>
        <ArrowRightStartOnRectangleIcon aria-hidden className="size-4 rtl:rotate-180" />
        {t('login.signOut')}
      </button>
      {problem}
    </>
  );
}

/** Who is signed in, for a dashboard that several people use. */
export function AccountMenu({ className }: { className: string }) {
  const { t } = useTranslation();
  const { session } = useAuth();
  const { signOut, problem } = useSignOut();
  const [changing, setChanging] = useState(false);
  if (!session) return null;
  const { name, role } = session;
  return (
    <>
      <Menu
        label={name}
        placement="top"
        trigger={(props) => (
          <button {...props} type="button" aria-label={t('login.account', { name, role: t(`people.roles.${role}.name`) })} className={className}>
            <UserIcon aria-hidden />
            <bdi className="truncate">{name}</bdi>
            <span className="shrink-0 text-xs text-ink-3">{t(`people.roles.${role}.name`)}</span>
          </button>
        )}
        items={[
          ...(session.method === 'sso' || session.method === 'ad' ? [] : [{ id: 'password', label: t('login.change'), onSelect: () => setChanging(true) }]),
          { id: 'sign-out', label: t('login.signOut'), onSelect: () => void signOut() },
        ]}
      />
      <ChangePassword open={changing} onClose={() => setChanging(false)} />
      {problem}
    </>
  );
}
