import { type ComponentProps, type ReactNode, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { SpecSummary } from '../shared/protocol';
import { specStatus } from '../../../src/dashboard_frontend/src/api/phases';

export type Status = ReturnType<typeof specStatus>;

export function Icon({ name }: { name: string }) {
  return <span aria-hidden className={`codicon codicon-${name}`} />;
}

/** A button with only an icon. The label is the tooltip and what a screen reader says. */
export function IconButton({ icon, label, ...rest }: { icon: string; label: string } & ComponentProps<'button'>) {
  return (
    <button type="button" title={label} aria-label={label} {...rest} className={`icon-button ${rest.className ?? ''}`}>
      <Icon name={icon} />
    </button>
  );
}

/** The dot repeats what the word says, so colour never carries the meaning alone. */
export function StatusText({ status }: { status: Status }) {
  const { t } = useTranslation();
  return (
    <span className="status">
      <span aria-hidden className={`dot ${status}`} />
      {t(`status.${status}`)}
    </span>
  );
}

export function Progress({ done, total, label }: { done: number; total: number; label: string }) {
  return <progress aria-label={label} value={done} max={total || 1} />;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <p>{title}</p>
      {children && <p className="quiet">{children}</p>}
    </div>
  );
}

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <div className="section-title">
        <h2>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Choose one of the active specs. Shared by tasks and logs. */
export function SpecPicker({ specs, value, onChange }: { specs: SpecSummary[]; value: string; onChange: (name: string) => void }) {
  const { t } = useTranslation();
  return (
    <select aria-label={t('reviews.columns.spec')} value={value} onChange={(e) => onChange(e.target.value)}>
      {!value && <option value="">{t('list.chooseSpec')}</option>}
      {specs.map((spec) => (
        <option key={spec.name} value={spec.name}>
          {spec.displayName}
        </option>
      ))}
    </select>
  );
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['day', 86_400_000],
  ['hour', 3_600_000],
  ['minute', 60_000],
];

/** Keeps "5 minutes ago" true while the view stays open. */
export function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export function Ago({ at }: { at?: string }) {
  const { i18n } = useTranslation();
  const now = useNow();
  if (!at) return null;
  const date = new Date(at);
  const passed = Math.max(0, now - date.getTime());
  const [unit, size] = UNITS.find(([, ms]) => passed >= ms) ?? UNITS[2]!;
  const format = new Intl.RelativeTimeFormat(i18n.language, { numeric: 'auto', style: 'short' });
  return (
    <time dateTime={at} title={date.toLocaleString(i18n.language)}>
      {passed < 60_000 ? format.format(0, 'second') : format.format(-Math.floor(passed / size), unit)}
    </time>
  );
}
