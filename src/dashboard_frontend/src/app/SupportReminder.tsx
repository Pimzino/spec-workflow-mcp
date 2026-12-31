import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { HeartIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { SUPPORT_URL } from '../lib/links';
import { readStored, writeStored } from '../lib/useStoredState';
import { Button, buttonClass } from '../ui/Button';
import { IconButton } from '../ui/IconButton';

const KEY = 'spec-workflow-support-reminder';
const DAY = 86_400_000;
/** Nothing in the first two weeks of use, then at most once every two months, and half a year after a donation. */
const FIRST = 14 * DAY;
const AGAIN = 60 * DAY;
const THANKS = 180 * DAY;

/** When the reminder may show next, or never. Stored the first time the dashboard opens. */
type Next = number | 'never';

function due(): boolean {
  const next = readStored<Next | null>(KEY, null);
  if (next === null) writeStored(KEY, Date.now() + FIRST);
  return typeof next === 'number' && Date.now() >= next;
}

/** A card under the messages that asks for support. It blocks nothing and any answer puts it away. */
export function SupportReminder() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(due);
  if (!open) return null;
  const close = (next: Next) => {
    writeStored(KEY, next);
    setOpen(false);
  };
  const later = () => close(Date.now() + AGAIN);
  return (
    <aside aria-labelledby="support-reminder" className="toast-in pointer-events-auto rounded-panel bg-raised p-4 shadow-float">
      <div className="flex items-start gap-3">
        <HeartIcon className="mt-0.5 size-5 shrink-0 text-ink-2" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 id="support-reminder" className="font-medium">{t('support.reminder.title')}</h2>
          <p className="mt-1 text-sm text-ink-2">{t('support.reminder.body')}</p>
        </div>
        <IconButton label={t('ui.close')} size="sm" onClick={later} className="-me-1 -mt-1">
          <XMarkIcon />
        </IconButton>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
        <Button variant="ghost" size="sm" className="me-auto" onClick={() => close('never')}>{t('support.reminder.never')}</Button>
        <div className="flex gap-2">
          <Button size="sm" onClick={later}>{t('support.reminder.later')}</Button>
          <a href={SUPPORT_URL} target="_blank" rel="noopener noreferrer" onClick={() => close(Date.now() + THANKS)} className={buttonClass('primary', 'sm')}>
            {t('support.reminder.donate')}
          </a>
        </div>
      </div>
    </aside>
  );
}
