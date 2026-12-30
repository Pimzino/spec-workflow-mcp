import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type Decision, MAX_DECISIONS, type ProjectState, type Review } from '../../shared/protocol';
import { Ago, Empty, Icon, IconButton, OnceButton } from '../ui';
import { send } from '../vscode';

const ACTIONS: [Decision, string, string][] = [
  ['approve', 'check', 'review.approve'],
  ['needs-revision', 'request-changes', 'review.requestChanges'],
  ['reject', 'close', 'review.reject'],
];

/** Agents often end a title with the kind of document, in English. Then it is not repeated. */
const KIND_IN_TITLE = { requirements: /requirement/i, design: /design/i, tasks: /task/i, steering: /steering/i };

export function ReviewRow({ review, picked, onPick }: { review: Review; picked?: boolean; onPick?: () => void }) {
  const { t } = useTranslation();
  const { kind, title, comments } = review;
  const label = kind === 'steering' ? t('reviews.kind.steering') : kind ? t(`phase.${kind}`) : t('reviews.kind.other');
  const named = kind && (KIND_IN_TITLE[kind].test(title) || title.toLowerCase().includes(label.toLowerCase()));
  const commentsText = `${t('review.commentsTitle')}: ${comments}`;
  return (
    <li className={onPick ? 'with-box' : 'with-actions'}>
      {onPick && <input type="checkbox" checked={picked} aria-label={t('table.select', { name: title })} onChange={onPick} />}
      <button type="button" className="row" title={t('list.openReview')} onClick={() => send({ type: 'open-review', id: review.id })}>
        <span>{title}</span>
        <span className="meta">
          {!named && <span>{label}</span>}
          <Ago at={review.createdAt} waiting />
          {comments > 0 && (
            <span role="img" aria-label={commentsText} title={commentsText} className="status">
              <Icon name="comment" />
              {comments}
            </span>
          )}
        </span>
      </button>
      {!onPick && (
        <div className="actions">
          {ACTIONS.map(([decision, icon, action]) => (
            <IconButton key={decision} icon={icon} label={`${t(action)}: ${title}`} title={t(action)} onClick={() => send({ type: 'decide', ids: [review.id], decision })} />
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
  const { reviews, specs, folder } = state;
  const groups = [...new Set(reviews.map((review) => review.group))].sort();
  // The chosen spec may have no reviews left
  const active = groups.includes(group) ? group : '';
  const shown = active ? reviews.filter((review) => review.group === active) : reviews;
  const chosen = shown.filter((review) => picked.has(review.id)).slice(0, MAX_DECISIONS).map((review) => review.id);
  const nameOf = (name: string) => (name === 'steering' ? t('reviews.kind.steering') : (specs.find((spec) => spec.name === name)?.displayName ?? name));

  // A project can choose another folder in its settings, so say whose documents these are
  const elsewhere = folder && !folder.isOpen && (
    <p className="elsewhere">
      {t('specs.columns.folder')}: <code>{folder.path}</code>
    </p>
  );
  if (reviews.length === 0)
    return (
      <>
        {elsewhere}
        <Empty title={t('reviews.none')}>{t('overview.queueHint')}</Empty>
      </>
    );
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
      {elsewhere}
      <div className="toolbar">
        {groups.length > 1 && (
          <select dir="auto" aria-label={t('reviews.columns.spec')} value={active} onChange={(e) => setGroup(e.target.value)}>
            <option value="">{t('list.allSpecs')}</option>
            {groups.map((name) => (
              <option key={name} value={name}>
                {nameOf(name)}
              </option>
            ))}
          </select>
        )}
        <button type="button" className="secondary" onClick={() => (picking ? stop() : setPicking(true))}>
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
          <div className="buttons">
            {ACTIONS.map(([decision, , label]) => (
              <OnceButton key={decision} className="secondary" disabled={chosen.length === 0} onClick={() => send({ type: 'decide', ids: chosen, decision })}>
                {t(label)}
              </OnceButton>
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
