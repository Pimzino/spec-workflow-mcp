import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BellIcon } from '@heroicons/react/24/outline';
import { cn } from '../lib/cn';
import { useTime } from '../lib/time';
import { IconButton } from '../ui/IconButton';
import { Popover } from '../ui/Popover';
import { useNotifications } from './NotificationProvider';

export function Inbox() {
  const { t } = useTranslation();
  const { inbox, markAllRead } = useNotifications();
  const time = useTime();
  const unread = inbox.filter((item) => !item.read);
  // Waiting reviews already have their yellow count. The dot is for everything else.
  const news = unread.filter((item) => item.text !== 'review').length;

  return (
    <Popover
      label={t('notify.title')}
      placement="bottom-start"
      className="w-80 p-1.5"
      trigger={(props) => (
        <IconButton {...props} label={news ? t('notify.titleUnread', { count: news }) : t('notify.title')}>
          <BellIcon />
          {news > 0 && <span className="absolute end-2 top-2 size-2 rounded-full bg-ink ring-2 ring-canvas" />}
        </IconButton>
      )}
    >
      {(close) => (
        <>
          <div className="flex items-center justify-between px-2.5 py-1.5">
            <h2 className="font-medium">{t('notify.title')}</h2>
            {unread.length > 0 && (
              <button type="button" onClick={markAllRead} className="text-[0.8125rem] text-ink-3 hover:text-ink">
                {t('notify.markRead')}
              </button>
            )}
          </div>
          {inbox.length === 0 && <p className="px-2.5 pb-3 text-ink-3">{t('notify.empty')}</p>}
          <ul>
            {inbox.slice(0, 30).map((item) => (
              <li key={item.key}>
                <Link to={item.href} onClick={close} className="flex gap-2.5 rounded-control px-2.5 py-2 hover:bg-hover">
                  <span className={cn('mt-1.5 size-1.5 shrink-0 rounded-full', !item.read && 'bg-ink')} aria-hidden />
                  <span className="min-w-0">
                    <span className={cn('block break-words', item.read ? 'text-ink-2' : 'font-medium')}>
                      {t(`notify.${item.text}`, item.params)}
                    </span>
                    <time dateTime={item.at} title={time.absolute(item.at)} className="text-xs text-ink-3">
                      {time.relative(item.at)}
                    </time>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </Popover>
  );
}
