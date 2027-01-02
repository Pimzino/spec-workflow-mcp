import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMay } from '../../api/AuthProvider';
import type { Discovery, DiscoveryDecision } from '../../types';
import { Button } from '../../ui/Button';
import { Facts } from '../../ui/Panel';
import { PanelSection } from '../../ui/SidePanel';
import { StatusBadge, type Status } from '../../ui/StatusBadge';
import { Tooltip } from '../../ui/Tooltip';

/** `changed` means that the page showed an older text, so nothing was saved. */
export type Decide = (item: Discovery, decision: DiscoveryDecision) => Promise<'saved' | 'changed' | 'failed'>;

const DECISIONS: DiscoveryDecision[] = ['plan-change', 'detail', 'not-right'];
const LOOK: Record<DiscoveryDecision, Status> = { 'plan-change': 'changes-requested', detail: 'written', 'not-right': 'written' };

function Item({ item, onDecide }: { item: Discovery; onDecide: Decide }) {
  const { summary, affects, evidence, proposal, decision } = item;
  const { t } = useTranslation();
  const badge = useId();
  const [changing, setChanging] = useState(false);
  const [saving, setSaving] = useState<DiscoveryDecision>();
  const [outdated, setOutdated] = useState(false);
  const change = useRef<HTMLButtonElement>(null);
  const pressed = useRef<HTMLButtonElement>(null);
  const answered = useRef(false);
  const mayDecide = useMay('reviewer');
  const asking = mayDecide && (!decision || changing);

  // The pressed button is gone once the answer is saved, so the keyboard goes on from here.
  // The live update can come before the answer, so this also waits for the end of saving
  useEffect(() => {
    if (asking || saving || !answered.current) return;
    answered.current = false;
    // Somebody who is somewhere else by now stays there
    if (document.activeElement === document.body) change.current?.focus();
  }, [asking, saving]);

  // A button that is off loses the focus. When nothing was saved, the keyboard goes on where it was.
  useEffect(() => {
    if (!saving && document.activeElement === document.body) pressed.current?.focus();
  }, [saving]);

  const decide = async (next: DiscoveryDecision, button: HTMLButtonElement) => {
    pressed.current = button;
    setOutdated(false);
    // The choice stays as it is
    if (next === decision) {
      answered.current = true;
      return setChanging(false);
    }
    setSaving(next);
    const result = await onDecide(item, next);
    answered.current = result === 'saved';
    setOutdated(result === 'changed');
    setSaving(undefined);
    if (answered.current) setChanging(false);
  };

  const facts = [
    { label: t('logs.discoveries.affects'), value: affects },
    { label: t('logs.discoveries.evidence'), value: evidence },
    { label: t('logs.discoveries.proposal'), value: proposal },
  ];
  return (
    <li className="space-y-2 py-3 last:pb-0">
      <p className="font-medium break-words">
        <bdi>{summary}</bdi>
      </p>
      <div className="flex h-7 items-center gap-1">
        <span id={badge} className="contents">
          {decision ? <StatusBadge status={LOOK[decision]} label={t(`logs.discoveries.decision.${decision}`)} /> : <StatusBadge status="in-review" label={t('logs.discoveries.new')} />}
        </span>
        {decision && mayDecide && (
          <Button ref={change} variant="ghost" size="sm" aria-describedby={badge} disabled={Boolean(saving)} onClick={() => { setChanging(!changing); setOutdated(false); }}>
            {t(changing ? 'ui.cancel' : 'logs.discoveries.change')}
          </Button>
        )}
      </div>
      <Facts
        className="text-xs"
        items={facts.filter(({ value }) => value).map(({ label, value }) => ({ label, value: <p className="break-words"><bdi>{value}</bdi></p> }))}
      />
      {asking && outdated && (
        // Here and not in a toast: on a phone the panel covers those
        <p role="alert" className="text-xs">
          <strong className="block font-medium text-bad">{t('logs.discoveries.failed')}</strong>
          {t('logs.discoveries.changed')}
        </p>
      )}
      {asking && (
        <div role="group" aria-label={summary} className="flex flex-wrap gap-1.5 pt-1">
          {DECISIONS.map((option) => (
            <Tooltip key={option} id={`${badge}-${option}`} text={t(`logs.discoveries.meaning.${option}`)}>
              <Button size="sm" aria-describedby={`${badge}-${option}`} aria-pressed={decision && option === decision} className="scroll-mb-28 aria-pressed:border-ink-2 aria-pressed:bg-hover" loading={saving === option} disabled={Boolean(saving)} onClick={(e) => void decide(option, e.currentTarget)}>
                {t(`logs.discoveries.decision.${option}`)}
              </Button>
            </Tooltip>
          ))}
        </div>
      )}
    </li>
  );
}

/** What the agent learned about the plan. A person says what it means for it. */
export function Discoveries({ items, onDecide }: { items: Discovery[]; onDecide: Decide }) {
  const { t } = useTranslation();
  return (
    <PanelSection title={`${t('logs.discoveries.title')} (${items.length})`}>
      <ul className="divide-y divide-line">
        {items.map((item, i) => (
          <Item key={i} item={item} onDecide={onDecide} />
        ))}
      </ul>
    </PanelSection>
  );
}
