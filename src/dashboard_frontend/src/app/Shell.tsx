import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import { useProjects } from '../api/ProjectProvider';
import { useMedia } from '../lib/useMedia';
import { useStoredState } from '../lib/useStoredState';
import { Drawer } from '../ui/Dialog';
import { CommandPalette } from './CommandPalette';
import { ErrorBoundary } from './ErrorBoundary';
import { ItemProvider } from './Page';
import { PublicWarning } from './PublicWarning';
import { ShortcutsProvider } from './Shortcuts';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';

function ProjectNotice() {
  const { t } = useTranslation();
  const { missing, currentProject } = useProjects();
  if (!missing && currentProject?.available === false) {
    return (
      <div role="status" className="flex items-start gap-2.5 border-b border-line bg-bad-soft px-4 py-2.5 sm:px-6">
        <ExclamationTriangleIcon className="mt-0.5 size-4 shrink-0 text-bad" aria-hidden />
        <p>
          <strong className="font-medium">{t('projects.folderMissing')}</strong> <bdi dir="ltr" className="font-mono text-xs break-all">{currentProject.projectPath}</bdi>
          <span className="block text-ink-2">{t('projects.folderMissingHint')}</span>
        </p>
      </div>
    );
  }
  if (!missing) return null;
  return (
    <p role="status" className="border-b border-line bg-hover px-4 py-2 sm:px-6">
      {missing.current
        ? t('projects.gone', { name: missing.name })
        : t('projects.unavailable', { name: missing.name, current: currentProject?.projectName })}
    </p>
  );
}

/** Top bar over everything, sidebar, and a content area that scrolls on its own. */
export function Shell({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const desktop = useMedia('(min-width: 1024px)');
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [collapsed, setCollapsed] = useStoredState('spec-workflow-sidebar-collapsed', false);
  const main = useRef<HTMLElement>(null);

  useEffect(() => {
    setMenuOpen(false);
    setSearchOpen(false); // a link in a message leads to another page
    main.current?.scrollTo(0, 0);
  }, [pathname]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !document.querySelector('dialog[open]')) {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    addEventListener('keydown', onKeyDown);
    return () => removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <ShortcutsProvider>
      <ItemProvider>
        <a href="#main" className="sr-only z-50 rounded-control bg-ink px-4 py-2 text-on-ink focus:not-sr-only focus:fixed focus:start-3 focus:top-3">
          {t('nav.skip')}
        </a>
        <div className="flex h-dvh flex-col">
          <TopBar onMenu={desktop ? undefined : () => setMenuOpen(true)} onSearch={() => setSearchOpen(true)} />
          <div className="flex min-h-0 flex-1">
            {desktop && (
              <aside className={collapsed ? 'w-12 shrink-0 border-e border-line' : 'w-58 shrink-0 border-e border-line'}>
                <Sidebar collapsed={collapsed} onCollapse={() => setCollapsed(!collapsed)} />
              </aside>
            )}
            <main ref={main} id="main" tabIndex={-1} className="relative min-w-0 flex-1 overflow-y-auto outline-none focus-visible:outline-none">
              <PublicWarning />
              <ProjectNotice />
              {children}
            </main>
          </div>
        </div>
        {!desktop && (
          <Drawer open={menuOpen} onClose={() => setMenuOpen(false)} side="start" title={t('nav.menu')} hideTitle width="17rem" bodyClassName="p-0">
            <Sidebar />
          </Drawer>
        )}
        <ErrorBoundary fallback={null} resetKey={pathname}>
          <CommandPalette open={searchOpen} onClose={() => setSearchOpen(false)} />
        </ErrorBoundary>
      </ItemProvider>
    </ShortcutsProvider>
  );
}
