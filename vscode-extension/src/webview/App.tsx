import { type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { TABS, type Tab } from '../shared/protocol';
import { setTab, useProjectState, useTab } from './store';
import { ErrorBoundary, Icon } from './ui';
import { Folder } from './views/Folder';
import { Logs } from './views/Logs';
import { Overview } from './views/Overview';
import { Reviews } from './views/Reviews';
import { Specs } from './views/Specs';
import { Steering } from './views/Steering';
import { Tasks } from './views/Tasks';

const ICONS: Record<Tab, string> = { overview: 'dashboard', reviews: 'eye', specs: 'book', tasks: 'checklist', logs: 'history', steering: 'compass' };
const VIEWS = { overview: Overview, reviews: Reviews, specs: Specs, tasks: Tasks, logs: Logs, steering: Steering };

export function App() {
  const { t } = useTranslation();
  const state = useProjectState();
  const tab = useTab();
  if (!state) return null;
  if (!state.folder?.found) return <Folder folder={state.folder} />;

  const move = (e: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    const at = TABS.indexOf(tab);
    const towards = step && (document.documentElement.dir === 'rtl' ? -step : step);
    const next = e.key === 'Home' ? TABS[0] : e.key === 'End' ? TABS.at(-1) : towards && TABS.at((at + towards) % TABS.length);
    if (!next) return;
    e.preventDefault();
    setTab(next);
    document.getElementById(`tab-${next}`)?.focus();
  };
  const discoveries = state.specs.reduce((total, spec) => total + spec.newDiscoveries, 0);
  const nameOf = (id: Tab) => t(id === 'logs' ? 'list.logs' : `nav.${id}`);
  const View = VIEWS[tab];
  return (
    <>
      <div role="tablist" aria-label={t('list.views')} className="tabs" onKeyDown={move}>
        {TABS.map((id) => {
          const count = { reviews: state.reviews.length, logs: discoveries }[id as string] ?? 0;
          const label = nameOf(id);
          const full = count ? `${label}: ${id === 'logs' ? t('logs.discoveries.newCount', { count }) : count}` : label;
          return (
            <button key={id} id={`tab-${id}`} type="button" role="tab" aria-selected={id === tab} aria-controls="view" aria-label={full} title={full} tabIndex={id === tab ? 0 : -1} onClick={() => setTab(id)}>
              <Icon name={ICONS[id]} />
              <span className="tab-label">{label}</span>
              {count > 0 && <span className="count">{count}</span>}
            </button>
          );
        })}
      </div>
      <h1 className="view-name">{nameOf(tab)}</h1>
      <main id="view" role="tabpanel" aria-labelledby={`tab-${tab}`} key={tab}>
        <ErrorBoundary message={t('ui.crashed')}>
          <View state={state} />
        </ErrorBoundary>
      </main>
    </>
  );
}
