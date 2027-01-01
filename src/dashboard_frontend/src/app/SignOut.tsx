import { useTranslation } from 'react-i18next';
import { ArrowRightStartOnRectangleIcon } from '@heroicons/react/24/outline';
import { useAuth } from '../api/AuthProvider';
import { send } from '../api/client';

export function SignOut({ className }: { className: string }) {
  const { t } = useTranslation();
  const { reload } = useAuth();
  return (
    <button type="button" className={className} onClick={() => void send('POST', '/api/auth/sign-out').then(reload)}>
      <ArrowRightStartOnRectangleIcon aria-hidden className="size-4 rtl:rotate-180" />
      {t('login.signOut')}
    </button>
  );
}
