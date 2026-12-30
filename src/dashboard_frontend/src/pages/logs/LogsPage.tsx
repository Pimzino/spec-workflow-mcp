import { useTranslation } from 'react-i18next';
import { PageHeader } from '../../app/Page';
import { LogsView, type LogRow } from './LogsView';

export function useLogFacts() {
  const { t, i18n } = useTranslation();
  const format = new Intl.NumberFormat(i18n.language);
  return (logs: LogRow[] | undefined) => {
    const sum = (key: 'linesAdded' | 'linesRemoved') => format.format(logs?.reduce((n, log) => n + log[key], 0) ?? 0);
    return logs && t('logs.facts', { count: logs.length, added: sum('linesAdded'), removed: sum('linesRemoved') });
  };
}

export default function LogsPage() {
  const { t } = useTranslation();
  const facts = useLogFacts();
  return <LogsView header={(logs) => <PageHeader title={t('nav.logs')} facts={facts(logs)} />} />;
}
