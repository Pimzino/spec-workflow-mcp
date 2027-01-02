import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { specStatus } from '../../../../src/dashboard_frontend/src/api/phases';
import { DOCUMENTS, type ProjectState, type SpecSummary } from '../../shared/protocol';
import { setTab } from '../store';
import { Ago, Empty, Icon, StatusText } from '../ui';
import { send } from '../vscode';

export function Specs({ state }: { state: ProjectState }) {
  const { t } = useTranslation();
  const [archived, setArchived] = useState(state.selected?.archived ?? false);
  // A spec that was chosen elsewhere is open
  const [open, setOpen] = useState(state.selected?.name);
  const [query, setQuery] = useState('');
  const all = archived ? state.archived : state.specs;
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const specs = all.filter((spec) => words.every((word) => `${spec.displayName} ${spec.name}`.toLowerCase().includes(word)));
  const show = (value: boolean) => {
    setArchived(value);
    setOpen(undefined);
  };
  return (
    <>
      <div className="toolbar">
        <input type="search" placeholder={t('specs.search')} aria-label={t('specs.search')} value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <div className="toolbar segments" role="group" aria-label={t('specs.views')}>
        {[false, true].map((value) => (
          <button key={`${value}`} type="button" className="secondary" aria-pressed={archived === value} onClick={() => show(value)}>
            {t(value ? 'specs.archived' : 'specs.active')} <span className="quiet">{(value ? state.archived : state.specs).length}</span>
          </button>
        ))}
      </div>
      {specs.length === 0 && <Empty title={t(all.length ? 'search.none' : archived ? 'specs.noArchived' : 'specs.none')} />}
      <ul className="rows">
        {specs.map((spec) => (
          <Spec key={spec.name} spec={spec} archived={archived} open={open === spec.name} onToggle={() => setOpen(open === spec.name ? undefined : spec.name)} />
        ))}
      </ul>
    </>
  );
}

function Spec({ spec, archived, open, onToggle }: { spec: SpecSummary; archived: boolean; open: boolean; onToggle: () => void }) {
  const { t } = useTranslation();
  const { completed = 0, total = 0 } = spec.taskProgress ?? {};
  const go = (tab: 'tasks' | 'logs') => {
    send({ type: 'select', spec: spec.name, archived });
    setTab(tab);
  };
  return (
    <li>
      <button type="button" className="row" aria-expanded={open} onClick={onToggle}>
        <span className="name">
          <Icon name={open ? 'chevron-down' : 'chevron-right'} />
          {spec.displayName}
        </span>
        <span className="meta indented">
          <StatusText status={specStatus(spec, [])} />
          {total > 0 && <bdi dir="ltr">{`${completed} / ${total}`}</bdi>}
          <Ago at={spec.lastModified} edited />
        </span>
      </button>
      {open && (
        <div className="details">
          <ul className="rows">
            {DOCUMENTS.map((document) => {
              const { exists = false, status = 'missing' } = (spec.phases?.[document] ?? {}) as { exists?: boolean; status?: 'missing' | 'unreadable' };
              return (
                <li key={document}>
                  <button type="button" className="row line" disabled={!exists} onClick={() => send({ type: 'open-document', spec: spec.name, archived, document })}>
                    <span>{t(`phase.${document}`)}</span>
                    <StatusText status={status} />
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="buttons">
            {!archived && (
              <button type="button" className="secondary" onClick={() => go('tasks')}>
                {t('list.showTasks')}
              </button>
            )}
            {!archived && (
              <button type="button" className="secondary" onClick={() => go('logs')}>
                {t('list.showLogs')}
              </button>
            )}
            <button type="button" className="secondary" onClick={() => send({ type: archived ? 'restore' : 'archive', spec: spec.name })}>
              {t(archived ? 'specs.restore' : 'specs.archive')}
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
