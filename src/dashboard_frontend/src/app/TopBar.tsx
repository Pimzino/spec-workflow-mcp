import { Fragment, useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Bars3Icon, MagnifyingGlassIcon, QuestionMarkCircleIcon } from '@heroicons/react/24/outline';
import { useProjects } from '../api/ProjectProvider';
import { useWs } from '../api/WebSocketProvider';
import { cn } from '../lib/cn';
import { Inbox } from '../notifications/Inbox';
import { IconButton } from '../ui/IconButton';
import { Kbd } from '../ui/Kbd';
import { Mark } from '../ui/Mark';
import { sectionOf } from './navigation';
import { useItem } from './Page';
import { useShortcutHelp } from './Shortcuts';

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

function Breadcrumb() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const { currentProject } = useProjects();
  const item = useItem();
  const section = sectionOf(pathname);
  const crumbs = [
    { label: t('projects.title'), to: '/projects' },
    ...(pathname === '/projects' ? [] : [{ label: currentProject?.projectName ?? '', to: '/' }]),
    ...(section ? [{ label: t(section.label), to: section.path }] : []),
    ...(item ? [{ label: item, to: pathname }] : []),
  ];
  return (
    <nav aria-label={t('nav.breadcrumb')} className="min-w-0 flex-1 max-md:hidden">
      <ol className="flex min-w-0 items-center gap-1.5">
        {crumbs.map((crumb, i) => {
          const last = i === crumbs.length - 1;
          return (
            <Fragment key={i}>
              {i > 0 && (
                <li aria-hidden className="text-ink-3">
                  /
                </li>
              )}
              <li className={cn('truncate', last ? 'min-w-0' : 'shrink-0')}>
                {last ? (
                  <span aria-current="page">{crumb.label}</span>
                ) : (
                  <Link to={crumb.to} className="text-ink-3 hover:text-ink">
                    {crumb.label}
                  </Link>
                )}
              </li>
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}

/** A short interruption is normal while a server restarts. It is reported only after three seconds. */
function Connection() {
  const { t } = useTranslation();
  const { connected } = useWs();
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (connected) return setLate(false);
    const timer = setTimeout(() => setLate(true), 3_000);
    return () => clearTimeout(timer);
  }, [connected]);
  return (
    <span role="status" title={late ? t('connection.detail') : undefined} className="flex items-center gap-1.5 px-2 text-xs whitespace-nowrap text-ink-3">
      <span aria-hidden className={cn('size-1.75 rounded-full', late ? 'bg-bad' : 'bg-ok')} />
      <span className={cn(!late && 'max-lg:sr-only', late && 'text-ink')}>{late ? t('connection.lost') : t('connection.ok')}</span>
    </span>
  );
}

export function TopBar({ onMenu, onSearch }: { onMenu?: () => void; onSearch: () => void }) {
  const { t } = useTranslation();
  const showHelp = useShortcutHelp();
  return (
    <header className="flex h-12 items-center gap-2 border-b border-line px-2 md:px-3">
      {onMenu && (
        <IconButton label={t('nav.openMenu')} onClick={onMenu}>
          <Bars3Icon />
        </IconButton>
      )}
      <Link to="/" className="flex shrink-0 items-center gap-2 pe-3 font-semibold max-md:flex-1">
        <Mark className="size-5" />
        Spec Workflow
      </Link>
      <Breadcrumb />
      <button
        type="button"
        onClick={onSearch}
        className="touch flex h-8 w-72 items-center gap-2 rounded-control border border-line bg-paper px-2.5 text-ink-3 transition-colors duration-150 hover:border-edge hover:text-ink-2 max-md:w-10 max-md:justify-center max-md:border-transparent max-md:bg-transparent"
        aria-label={t('search.open')}
      >
        <MagnifyingGlassIcon className="size-4 shrink-0" aria-hidden />
        <span className="flex-1 text-start max-md:hidden">{t('search.open')}</span>
        <Kbd className="max-md:hidden">{isMac ? '⌘ K' : 'Ctrl K'}</Kbd>
      </button>
      <Connection />
      <Inbox />
      <IconButton label={t('shortcuts.title')} shortcut="?" onClick={showHelp} className="max-md:hidden">
        <QuestionMarkCircleIcon />
      </IconButton>
    </header>
  );
}
