import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRightStartOnRectangleIcon, UserIcon } from '@heroicons/react/24/outline';
import { useAuth } from '../api/AuthProvider';
import { send } from '../api/client';
import { keepAsking, mayLeave } from '../lib/unsaved';
import { ChangePassword } from '../pages/login/ChangePassword';
import { Menu } from '../ui/Menu';

function useSignOut() {
  const { reload } = useAuth();
  return async () => {
    if (!(await mayLeave())) return;
    const { ok } = await send('POST', '/api/auth/sign-out');
    if (!ok) keepAsking();
    // The person has just said that unsaved text may go
    await reload(ok);
  };
}

export function SignOut({ className }: { className: string }) {
  const { t } = useTranslation();
  const signOut = useSignOut();
  return (
    <button type="button" className={className} onClick={() => void signOut()}>
      <ArrowRightStartOnRectangleIcon aria-hidden className="size-4 rtl:rotate-180" />
      {t('login.signOut')}
    </button>
  );
}

/** Who is signed in, for a dashboard that several people use. */
export function AccountMenu({ className }: { className: string }) {
  const { t } = useTranslation();
  const { session } = useAuth();
  const signOut = useSignOut();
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
    </>
  );
}
