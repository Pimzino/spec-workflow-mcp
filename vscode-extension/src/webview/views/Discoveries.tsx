import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DISCOVERY_DECISIONS, type Discovery, type DiscoveryDecision } from '../../shared/protocol';
import { ExplainedButton, type Status, StatusText } from '../ui';

const LOOK: Record<DiscoveryDecision, Status> = { 'plan-change': 'changes-requested', detail: 'written', 'not-right': 'written' };

/** What still needs a person: new discoveries, and plans that should change. Without either, only how many there are. */
export function DiscoveryMarks({ items = [] }: { items?: Discovery[] }) {
  const { t } = useTranslation();
  const fresh = items.filter(({ decision }) => !decision).length;
  const planChange = items.some(({ decision }) => decision === 'plan-change');
  if (!items.length) return null;
  return (
    <span className="marks">
      {fresh > 0 && <StatusText status="in-review" label={t('logs.discoveries.newCount', { count: fresh })} />}
      {planChange && <StatusText status="changes-requested" label={t('logs.discoveries.decision.plan-change')} />}
      {!fresh && !planChange && <StatusText status="written" label={t('logs.discoveries.count', { count: items.length })} />}
    </span>
  );
}

/** What the agent learned about the plan. A person says what it means for it. */
export function Discoveries({ items, onDecide }: { items: Discovery[]; onDecide: (item: Discovery, decision: DiscoveryDecision) => void }) {
  const { t } = useTranslation();
  return (
    <div>
      <dt>
        {t('logs.discoveries.title')} ({items.length})
      </dt>
      {items.map((item, i) => (
        <Item key={i} item={item} onDecide={(decision) => onDecide(item, decision)} />
      ))}
    </div>
  );
}

function Item({ item, onDecide }: { item: Discovery; onDecide: (decision: DiscoveryDecision) => void }) {
  const { t } = useTranslation();
  const status = useId();
  const [changing, setChanging] = useState(false);
  const [saving, setSaving] = useState(false);
  const change = useRef<HTMLButtonElement>(null);
  const { summary, affects, evidence, proposal, decision } = item;
  const asking = !decision || changing;

  // The pressed button is gone once the answer is saved, so the keyboard goes on from here
  const answered = useRef<DiscoveryDecision>(undefined);
  useEffect(() => {
    if (asking || !answered.current) return;
    answered.current = undefined;
    // Unless the person is somewhere else by now
    if (document.activeElement === document.body) change.current?.focus();
  }, [asking]);

  // The extension answers with a new state, also when it could not save. An open choice stays until its answer is saved.
  useEffect(() => {
    setSaving(false);
    if (decision === answered.current) setChanging(false);
  }, [item]);

  const facts = [
    [t('logs.discoveries.affects'), affects],
    [t('logs.discoveries.evidence'), evidence],
    [t('logs.discoveries.proposal'), proposal],
  ];
  return (
    <dd className="discovery">
      <strong>
        <bdi>{summary}</bdi>
      </strong>
      <span className="decision">
        <span id={status}>
          <StatusText status={decision ? LOOK[decision] : 'in-review'} label={t(decision ? `logs.discoveries.decision.${decision}` : 'logs.discoveries.new')} />
        </span>
        {decision && (
          <button ref={change} type="button" className="link" aria-describedby={status} aria-disabled={saving} onClick={() => !saving && setChanging(!changing)}>
            {t(changing ? 'ui.cancel' : 'logs.discoveries.change')}
          </button>
        )}
      </span>
      {facts
        .filter(([, value]) => value)
        .map(([label, value]) => (
          <span key={label}>
            <span className="quiet">{label}:</span> <bdi>{value}</bdi>
          </span>
        ))}
      {asking && (
        <span role="group" aria-label={summary} className="buttons">
          {DISCOVERY_DECISIONS.map((option) => (
            <ExplainedButton
              key={option}
              explanation={t(`logs.discoveries.meaning.${option}`)}
              className="secondary"
              aria-pressed={decision && option === decision}
              aria-disabled={saving}
              onClick={() => {
                if (saving) return;
                answered.current = option;
                // The choice stays as it is
                if (option === decision) return setChanging(false);
                setSaving(true);
                onDecide(option);
              }}
            >
              {t(`logs.discoveries.decision.${option}`)}
            </ExplainedButton>
          ))}
        </span>
      )}
    </dd>
  );
}
