import { useTranslation } from 'react-i18next';
import type { ProjectState } from '../../shared/protocol';
import { Ago, StatusText } from '../ui';
import { send } from '../vscode';

export function Steering({ state }: { state: ProjectState }) {
  const { t } = useTranslation();
  const missing = state.steering.some(({ status }) => status === 'missing');
  return (
    <>
      <ul className="rows">
        {state.steering.map(({ name, status, lastModified }) => (
          <li key={name}>
            <button type="button" className="row" disabled={status === 'missing'} onClick={() => send({ type: 'open-steering', document: name })}>
              <span className="name">{t(`steering.${name}.title`)}</span>
              <span className="meta">
                <StatusText status={status} />
                <Ago at={lastModified} edited />
              </span>
              <span className="quiet hint">{t(`steering.${name}.hint`)}</span>
            </button>
          </li>
        ))}
      </ul>
      {missing && (
        <div className="buttons padded">
          <p className="quiet">{t('list.steeringPrompt')}</p>
          <p>{t('steering.prompt')}</p>
          <button type="button" className="secondary" onClick={() => send({ type: 'copy-steering-prompt' })}>
            {t('tasks.copyPrompt')}
          </button>
        </div>
      )}
    </>
  );
}
