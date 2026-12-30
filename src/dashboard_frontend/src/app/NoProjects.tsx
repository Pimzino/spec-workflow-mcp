import { useTranslation } from 'react-i18next';
import { Command } from '../ui/states';

export function NoProjects() {
  const { t } = useTranslation();
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center px-6">
      <h1 className="text-2xl font-medium">{t('noProjects.title')}</h1>
      <p className="mt-2 text-ink-2">{t('noProjects.body')}</p>
      <Command text="npx -y @pimzino/spec-workflow-mcp@latest /path/to/project" className="mt-6 bg-hover" />
      <p className="mt-3 text-[0.8125rem] text-ink-3">{t('noProjects.hint')}</p>
    </main>
  );
}
