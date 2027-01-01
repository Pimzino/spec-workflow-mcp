import { useTranslation } from 'react-i18next';
import { CheckIcon, ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import { frame } from '../../ui/Panel';

export interface Step {
  text: string;
  /** Not reached yet when missing. */
  ok?: boolean;
  /** What to do about it. */
  help?: string;
}

/** What a connection to a server of the company was tested for, one after another. */
export function TestSteps({ steps }: { steps: Step[] }) {
  const { t } = useTranslation();
  return (
    <ul aria-live="polite" className={frame}>
      {steps.map(({ text, ok, help }) => (
        <li key={text} className="flex items-start gap-2.5 border-b border-line px-4 py-2.5 last:border-b-0">
          {ok ? <CheckIcon className="mt-0.5 size-4 shrink-0 text-ok" aria-hidden /> : ok === false ? <ExclamationTriangleIcon className="mt-0.5 size-4 shrink-0 text-bad" aria-hidden /> : <span aria-hidden className="m-1 mt-1.5 size-2 shrink-0 rounded-full border border-ink-3" />}
          <div>
            <p className={ok === undefined ? 'text-ink-3' : 'font-medium'}>
              {text}
              {ok === undefined && <span className="sr-only"> ({t('company.notTested')})</span>}
            </p>
            {help && <p className="text-ink-2">{help}</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}
