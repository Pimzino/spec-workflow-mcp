import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { Bars3Icon, SignalSlashIcon } from '@heroicons/react/24/outline';
import { useProjects } from '../api/ProjectProvider';
import { useWs } from '../api/WebSocketProvider';
import { Inbox } from '../notifications/Inbox';
import { Drawer } from '../ui/Dialog';
import { IconButton } from '../ui/IconButton';
import { useMedia } from '../lib/useMedia';
import { ShortcutsProvider } from './Shortcuts';
import { Sidebar } from './Sidebar';

/** Says something only when live updates have been gone long enough to matter. */
function ConnectionNotice() {
  const { t } = useTranslation();
  const { connected } = useWs();
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (connected) return setLate(false);
    const timer = setTimeout(() => setLate(true), 3_000);
    return () => clearTimeout(timer);
  }, [connected]);
  if (!late) return null;
  return (
    <div role="status" className="flex items-center gap-2 bg-hover px-4 py-2 text-[0.8125rem] sm:px-8">
      <SignalSlashIcon className="size-4 shrink-0 text-bad" aria-hidden />
      <span>
        <strong className="font-medium">{t('connection.lost')}</strong> <span className="text-ink-2">{t('connection.detail')}</span>
      </span>
    </div>
  );
}

function MissingProjectNotice() {
  const { t } = useTranslation();
  const { missing, currentProject } = useProjects();
  if (!missing) return null;
  return (
    <p role="status" className="bg-hover px-4 py-2 text-[0.8125rem] sm:px-8">
      {missing.current
        ? t('projects.gone', { name: missing.name })
        : t('projects.unavailable', { name: missing.name, current: currentProject?.projectName })}
    </p>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const { currentProject } = useProjects();
  const desktop = useMedia('(min-width: 1024px)');
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    setMenuOpen(false);
    scrollTo(0, 0);
  }, [pathname]);

  return (
    <ShortcutsProvider>
      <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
        <a href="#main" className="sr-only z-50 rounded-control bg-ink px-4 py-2 text-on-ink focus:not-sr-only focus:fixed focus:start-3 focus:top-3">
          {t('nav.skip')}
        </a>
        {desktop ? (
          <aside className="sticky top-0 h-dvh">
            <Sidebar />
          </aside>
        ) : (
          <>
            <div className="flex h-14 items-center gap-1 px-2">
              <IconButton label={t('nav.openMenu')} aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}>
                <Bars3Icon />
              </IconButton>
              <span className="min-w-0 flex-1 truncate font-medium">{currentProject?.projectName}</span>
              <Inbox />
            </div>
            <Drawer open={menuOpen} onClose={() => setMenuOpen(false)} side="start" title={t('nav.menu')} hideTitle width="17rem" bodyClassName="p-0">
              <Sidebar inDrawer />
            </Drawer>
          </>
        )}
        <main id="main" tabIndex={-1} className="min-w-0 outline-none focus-visible:shadow-none focus-visible:outline-none">
          <ConnectionNotice />
          <MissingProjectNotice />
          {children}
        </main>
      </div>
    </ShortcutsProvider>
  );
}
