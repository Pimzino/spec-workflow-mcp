import { useTranslation } from 'react-i18next';
import { useHasLogin, useMay } from '../api/AuthProvider';
import { ButtonLink } from '../ui/Button';
import { Command } from '../ui/states';
import { SignOut } from './SignOut';

export function NoProjects() {
  const { t } = useTranslation();
  const hasLogin = useHasLogin();
  const isAdmin = useMay('admin');
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center px-6">
      <h1 className="text-2xl font-medium">{t('noProjects.title')}</h1>
      <p className="mt-2 text-ink-2">{t(isAdmin ? 'noProjects.body' : 'noProjects.askAdmin')}</p>
      {isAdmin && (
        <ButtonLink to="/connect" variant="primary" className="mt-6 self-start">
          {t('noProjects.connect')}
        </ButtonLink>
      )}
      {/* With a login, the address alone is not enough. The setup has the token. */}
      {!hasLogin && (
        <>
          <p className="mt-8 text-ink-2">{t('noProjects.address')}</p>
          <Command text={`${window.location.origin}/mcp`} className="mt-2 bg-hover" />
        </>
      )}
      <p className="mt-4 text-sm text-ink-3">{t('noProjects.hint')}</p>
      {hasLogin && <SignOut className="touch mt-8 flex items-center gap-2 self-start text-ink-2 hover:text-ink" />}
    </main>
  );
}
