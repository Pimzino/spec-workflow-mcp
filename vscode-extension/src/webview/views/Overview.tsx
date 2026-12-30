import { useTranslation } from 'react-i18next';
import { specStatus } from '../../../../src/dashboard_frontend/src/api/phases';
import type { ProjectState, Tab } from '../../shared/protocol';
import { setTab } from '../store';
import { Ago, Empty, Progress, Section, StatusText } from '../ui';
import { send } from '../vscode';
import { FolderButtons } from './Folder';
import { ReviewRow } from './Reviews';

const SHOWN = 3;

export function Overview({ state }: { state: ProjectState }) {
  const { t } = useTranslation();
  const { specs, reviews, folder } = state;
  const sum = (key: 'total' | 'completed' | 'blocked') => specs.reduce((total, spec) => total + (spec.taskProgress?.[key] ?? 0), 0);
  const running = specs.filter((spec) => specStatus(spec, []) === 'in-progress').length;
  const [done, total] = [sum('completed'), sum('total')];
  const figures: [string, string, Tab][] = [
    [t('overview.pending'), `${reviews.length}`, 'reviews'],
    [t('overview.running'), `${running}`, 'specs'],
    [t('overview.done'), t('overview.doneOf', { done, total }), 'tasks'],
    [t('overview.blocked'), `${sum('blocked')}`, 'tasks'],
  ];
  const all = (tab: Tab, count: number) =>
    count > SHOWN && (
      <button type="button" className="link" onClick={() => setTab(tab)}>
        {t('overview.viewAll', { count })}
      </button>
    );
  return (
    <>
      <div className="figures">
        {figures.map(([label, value, tab]) => (
          <button key={label} type="button" onClick={() => setTab(tab)}>
            <span className="quiet">{label}</span> <strong>{value}</strong>
          </button>
        ))}
      </div>
      {total > 0 && <Progress done={done} total={total} label={t('overview.done')} />}
      <Section title={t('overview.queue')} action={all('reviews', reviews.length)}>
        {reviews.length === 0 && <p className="quiet padded">{t('overview.queueEmpty')}</p>}
        <ul className="rows">
          {reviews.slice(0, SHOWN).map((review) => (
            <ReviewRow key={review.id} review={review} />
          ))}
        </ul>
      </Section>
      <Section title={t('nav.specs')} action={all('specs', specs.length)}>
        {specs.length === 0 && <Empty title={t('specs.none')}>{t('overview.specPromptHint')} {t('overview.specPrompt')}</Empty>}
        <ul className="rows">
          {specs.slice(0, SHOWN).map((spec) => (
            <li key={spec.name}>
              <button
                type="button"
                className="row"
                onClick={() => {
                  send({ type: 'select', spec: spec.name, archived: false });
                  setTab('specs');
                }}
              >
                <span className="name">{spec.displayName}</span>
                <span className="meta">
                  <StatusText status={specStatus(spec, [])} />
                  <Ago at={spec.lastModified} edited />
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Section>
      {folder && (
        <Section title={t('specs.columns.folder')}>
          <div className="padded">
            <code title={folder.path}>{folder.path}</code>
            <FolderButtons custom={folder.custom} />
          </div>
        </Section>
      )}
    </>
  );
}
