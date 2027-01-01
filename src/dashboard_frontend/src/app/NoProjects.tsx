import { useTranslation } from 'react-i18next';
import { ButtonLink } from '../ui/Button';
import { Command } from '../ui/states';

export function NoProjects() {
  const { t } = useTranslation();
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center px-6">
      <h1 className="text-2xl font-medium">{t('noProjects.title')}</h1>
      <p className="mt-2 text-ink-2">{t('noProjects.body')}</p>
      <Command text={`${window.location.origin}/mcp`} className="mt-6 bg-hover" />
      <ButtonLink to="/connect" variant="primary" className="mt-4 self-start">
        {t('noProjects.connect')}
      </ButtonLink>
      <p className="mt-4 text-sm text-ink-3">{t('noProjects.hint')}</p>
    </main>
  );
}
