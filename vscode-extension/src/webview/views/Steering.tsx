import { useTranslation } from 'react-i18next';
import type { ProjectState } from '../../shared/protocol';
import { Ago, StatusText } from '../ui';
import { send } from '../vscode';

export function Steering({ state }: { state: ProjectState }) {
  const { t } = useTranslation();
  return (
    <>
      <ul className="rows">
        {state.steering.map(({ name, status, lastModified }) => (
          <li key={name}>
            <button type="button" className="row" disabled={status === 'missing'} onClick={() => send({ type: 'open-steering', document: name })}>
              <span className="name">{t(`steering.${name}.title`)}</span>
              <span className="meta">
                <StatusText status={status} />
                <Ago at={lastModified} />
              </span>
              <span className="quiet hint">{t(`steering.${name}.hint`)}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="buttons padded">
        <button type="button" className="secondary" onClick={() => send({ type: 'copy-steering-prompt' })}>
          {t('tasks.copyPrompt')}
        </button>
        <span className="quiet">{t('steering.prompt')}</span>
      </div>
    </>
  );
}
