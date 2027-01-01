import { Trans, useTranslation } from 'react-i18next';
import { ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import { useAuth } from '../api/AuthProvider';
import { isLocal } from '../lib/address';

/** Some forwarders leave no trace that the server could see, but the browser knows its own address. */
export function PublicWarning() {
  const { t } = useTranslation();
  if (useAuth().session?.mode !== 'off' || isLocal(location.hostname)) return null;
  return (
    <div role="alert" className="flex items-start gap-2.5 border-b border-line bg-bad-soft px-4 py-2.5 sm:px-6">
      <ExclamationTriangleIcon className="mt-0.5 size-4 shrink-0 text-bad" aria-hidden />
      <p>
        <strong className="font-medium">{t('login.public')}</strong>{' '}
        <Trans i18nKey="login.publicHint" components={{ code: <code className="font-mono text-xs" /> }} />
      </p>
    </div>
  );
}
