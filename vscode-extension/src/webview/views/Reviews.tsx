import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { sentenceCase } from '../../../../src/dashboard_frontend/src/lib/text';
import { type Decision, MAX_DECISIONS, type ProjectState, type Review } from '../../shared/protocol';
import { Ago, Empty, IconButton } from '../ui';
import { send } from '../vscode';

const ACTIONS: [Decision, string, string][] = [
  ['approve', 'check', 'review.approve'],
  ['needs-revision', 'edit', 'review.requestChanges'],
  ['reject', 'close', 'review.reject'],
];

export function ReviewRow({ review, picked, onPick }: { review: Review; picked?: boolean; onPick?: () => void }) {
  const { t } = useTranslation();
  const kind = review.kind === 'steering' ? t('reviews.kind.steering') : review.kind ? t(`phase.${review.kind}`) : t('reviews.kind.other');
  return (
    <li className="with-actions">
      {onPick && <input type="checkbox" checked={picked} aria-label={t('table.select', { name: review.title })} onChange={onPick} />}
      <button type="button" className="row" title={t('list.openReview')} onClick={() => send({ type: 'open-review', id: review.id })}>
        <span className="name">
          <span aria-hidden className="dot in-review" />
          {review.title}
        </span>
        <span className="meta">
          <span>{kind}</span>
          <Ago at={review.createdAt} />
          {review.comments > 0 && (
            <span>
              {t('review.commentsTitle')}: {review.comments}
            </span>
          )}
        </span>
      </button>
      {!onPick && (
        <div className="actions">
          {ACTIONS.map(([decision, icon, label]) => (
            <IconButton key={decision} icon={icon} label={`${t(label)}: ${review.title}`} title={t(label)} onClick={() => send({ type: 'decide', ids: [review.id], decision })} />
          ))}
        </div>
      )}
    </li>
  );
}

export function Reviews({ state }: { state: ProjectState }) {
  const { t } = useTranslation();
  const [group, setGroup] = useState('');
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const { reviews, specs } = state;
  const groups = [...new Set(reviews.map((review) => review.group))].sort();
  // The chosen spec may have no reviews left
  const active = groups.includes(group) ? group : '';
  const shown = active ? reviews.filter((review) => review.group === active) : reviews;
  const chosen = shown.filter((review) => picked.has(review.id)).slice(0, MAX_DECISIONS).map((review) => review.id);
  const nameOf = (name: string) => (name === 'steering' ? t('reviews.kind.steering') : (specs.find((spec) => spec.name === name)?.displayName ?? sentenceCase(name)));

  if (reviews.length === 0) return <Empty title={t('reviews.none')}>{t('overview.queueHint')}</Empty>;
  const toggle = (id: string) =>
    setPicked((before) => {
      const next = new Set(before);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const stop = () => {
    setPicking(false);
    setPicked(new Set());
  };
  return (
    <>
      <div className="toolbar">
        {groups.length > 1 && (
          <select aria-label={t('reviews.columns.spec')} value={active} onChange={(e) => setGroup(e.target.value)}>
            <option value="">{t('list.allSpecs')}</option>
            {groups.map((name) => (
              <option key={name} value={name}>
                {nameOf(name)}
              </option>
            ))}
          </select>
        )}
        <button type="button" className="secondary" aria-pressed={picking} onClick={() => (picking ? stop() : setPicking(true))}>
          {picking ? t('ui.cancel') : t('list.select')}
        </button>
      </div>
      {picking && (
        <div className="toolbar selection">
          <label>
            <input
              type="checkbox"
              checked={chosen.length === shown.length}
              ref={(box) => {
                if (box) box.indeterminate = chosen.length > 0 && chosen.length < shown.length;
              }}
              onChange={(e) => setPicked(new Set(e.target.checked ? shown.map((review) => review.id) : []))}
            />
            {t('table.selected', { count: chosen.length })}
          </label>
          <div className="actions">
            {ACTIONS.map(([decision, icon, label]) => (
              <IconButton
                key={decision}
                icon={icon}
                label={t(label)}
                disabled={chosen.length === 0}
                onClick={() => {
                  send({ type: 'decide', ids: chosen, decision });
                }}
              />
            ))}
          </div>
        </div>
      )}
      <ul className="rows">
        {shown.map((review) => (
          <ReviewRow key={review.id} review={review} picked={picked.has(review.id)} onPick={picking ? () => toggle(review.id) : undefined} />
        ))}
      </ul>
    </>
  );
}
