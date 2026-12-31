import { Component, type ComponentProps, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { SpecSummary } from '../shared/protocol';
import { specStatus } from '../../../src/dashboard_frontend/src/api/phases';
import { placeExplanation, watchScroll } from '../../../src/dashboard_frontend/src/ui/place';

export type Status = ReturnType<typeof specStatus>;

export function Icon({ name }: { name: string }) {
  return <span aria-hidden className={`codicon codicon-${name}`} />;
}

/** For a decision. The list moves up afterwards, so the second half of a double click or a held key would hit the next entry. */
export function OnceButton({ onClick, ...rest }: ComponentProps<'button'>) {
  return <button type="button" {...rest} onKeyDown={(e) => e.repeat && e.preventDefault()} onClick={(e) => e.detail < 2 && onClick?.(e)} />;
}

/** One choice of a group. A mouse and the keyboard show what it means, and a screen reader says it. The `title` attribute leaves out the keyboard. */
export function ExplainedButton({ explanation, ...rest }: { explanation: string } & ComponentProps<'button'>) {
  const id = useId();
  const tip = useRef<HTMLSpanElement>(null);
  const timer = useRef<number>(undefined);
  const unwatch = useRef<() => void>(undefined);
  const hide = () => {
    clearTimeout(timer.current);
    unwatch.current?.();
    if (tip.current?.matches(':popover-open')) tip.current.hidePopover();
  };
  const show = (delay: number) => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const button = tip.current?.previousElementSibling;
      if (!tip.current || !button) return;
      tip.current.showPopover();
      placeExplanation(tip.current, button);
      unwatch.current?.();
      unwatch.current = watchScroll(button, hide);
    }, delay);
  };
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      unwatch.current?.();
    },
    [],
  );
  return (
    <span
      className="explained"
      onPointerEnter={(e) => e.pointerType === 'mouse' && show(450)}
      onPointerLeave={hide}
      onPointerDown={hide}
      onFocus={(e) => e.target.matches(':focus-visible') && show(0)}
      onBlur={hide}
      onClick={hide}
      onKeyDown={(e) => e.key === 'Escape' && hide()}
    >
      <OnceButton aria-describedby={id} {...rest} />
      <span ref={tip} id={id} popover="manual" aria-hidden className="tooltip">
        {explanation}
      </span>
    </span>
  );
}

/** A button with only an icon. The label is the tooltip and what a screen reader says. */
export function IconButton({ icon, label, ...rest }: { icon: string; label: string } & ComponentProps<'button'>) {
  return (
    <OnceButton title={label} aria-label={label} {...rest} className={`icon-button ${rest.className ?? ''}`}>
      <Icon name={icon} />
    </OnceButton>
  );
}

/** The dot repeats what the word says, so colour never carries the meaning alone. */
export function StatusText({ status, label }: { status: Status; label?: string }) {
  const { t } = useTranslation();
  return (
    <span className="status">
      <span aria-hidden className={`dot ${status}`} />
      {label ?? t(`status.${status}`)}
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

export class ErrorBoundary extends Component<{ children: ReactNode; message: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <Empty title={this.props.message} /> : this.props.children;
  }
}

/** Shows a first part of a long list. */
export function Long<T>({ items, children }: { items: T[]; children: (item: T, index: number) => ReactNode }) {
  const { t } = useTranslation();
  const [all, setAll] = useState(false);
  return (
    <>
      {(all ? items : items.slice(0, 50)).map(children)}
      {!all && items.length > 50 && (
        <dd>
          <button type="button" className="link" onClick={() => setAll(true)}>
            {t('ui.showAll', { count: items.length })}
          </button>
        </dd>
      )}
    </>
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
export function SpecPicker<T extends SpecSummary>({ specs, value, onChange, nameOf = (spec) => spec.displayName, title }: { specs: T[]; value: string; onChange: (name: string) => void; nameOf?: (spec: T) => string; title?: string }) {
  const { t } = useTranslation();
  return (
    <select dir="auto" title={title} aria-label={t('reviews.columns.spec')} value={value} onChange={(e) => onChange(e.target.value)}>
      {!value && <option value="">{t('list.chooseSpec')}</option>}
      {specs.map((spec) => (
        <option key={spec.name} value={spec.name}>
          {nameOf(spec)}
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

/**
 * `edited` says what happened then. `waiting` is the short form for a review, where only the length matters.
 */
export function Ago({ at, edited, waiting }: { at?: string; edited?: boolean; waiting?: boolean }) {
  const { t, i18n } = useTranslation();
  const now = useNow();
  if (!at) return null;
  const date = new Date(at);
  const passed = Math.max(0, now - date.getTime());
  const [unit, size] = UNITS.find(([, ms]) => passed >= ms) ?? UNITS[2]!;
  const amount = Math.floor(passed / size);
  const relative = new Intl.RelativeTimeFormat(i18n.language, { numeric: 'auto', style: 'short' });
  const time = passed < 60_000 ? relative.format(0, 'second') : waiting ? new Intl.NumberFormat(i18n.language, { style: 'unit', unit, unitDisplay: 'narrow' }).format(amount) : relative.format(-amount, unit);
  return (
    <time dateTime={at} title={date.toLocaleString(i18n.language)}>
      {edited ? t('list.edited', { time }) : time}
    </time>
  );
}
