import { useTranslation } from 'react-i18next';
import { ArrowRightStartOnRectangleIcon } from '@heroicons/react/24/outline';
import { useAuth } from '../api/AuthProvider';
import { send } from '../api/client';
import { keepAsking, mayLeave } from '../lib/unsaved';

export function SignOut({ className }: { className: string }) {
  const { t } = useTranslation();
  const { reload } = useAuth();
  const signOut = async () => {
    if (!(await mayLeave())) return;
    const { ok } = await send('POST', '/api/auth/sign-out');
    if (!ok) keepAsking();
    // The person has just said that unsaved text may go
    await reload(ok);
  };
  return (
    <button type="button" className={className} onClick={() => void signOut()}>
      <ArrowRightStartOnRectangleIcon aria-hidden className="size-4 rtl:rotate-180" />
      {t('login.signOut')}
    </button>
  );
}
