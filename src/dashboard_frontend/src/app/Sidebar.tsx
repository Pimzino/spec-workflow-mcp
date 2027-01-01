import { Link, NavLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BookOpenIcon, ChevronDoubleLeftIcon, HeartIcon, TagIcon } from '@heroicons/react/24/outline';
import { useApi } from '../api/ApiProvider';
import { useHasLogin, useIsTeam } from '../api/AuthProvider';
import { cn } from '../lib/cn';
import { DOCS_URL, SUPPORT_URL } from '../lib/links';
import { isNewer } from '../lib/version';
import { useActivity } from '../pages/activity/useActivity';
import { IconButton } from '../ui/IconButton';
import { StatusDot } from '../ui/StatusBadge';
import { Tooltip } from '../ui/Tooltip';
import { NAVIGATION, type Section } from './navigation';
import { ProjectSwitcher } from './ProjectSwitcher';
import { AccountMenu, SignOut } from './SignOut';

const row = 'touch flex h-7.5 items-center gap-2.5 rounded-control px-2 text-ink-2 transition-colors duration-150 hover:bg-hover hover:text-ink [&>svg]:size-4 [&>svg]:shrink-0';

function Item({ section, count, collapsed }: { section: Section; count?: { value: number; label: string }; collapsed?: boolean }) {
  const { t } = useTranslation();
  const label = t(section.label);
  const link = (
    <NavLink
      to={section.path}
      end={section.path === '/'}
      aria-label={collapsed ? label : undefined}
      className={({ isActive }) => cn(row, collapsed && 'justify-center px-0', isActive && 'bg-hover font-medium text-ink')}
    >
      <section.icon aria-hidden />
      {!collapsed && <span title={label} className="flex-1 truncate">{label}</span>}
      {!collapsed && count && count.value > 0 && (
        <span className="tabular flex items-center gap-1.5 text-xs font-normal text-ink-2">
          <StatusDot status="in-review" />
          <span aria-hidden>{count.value}</span>
          <span className="sr-only">{count.label}</span>
        </span>
      )}
    </NavLink>
  );
  return <li>{collapsed ? <Tooltip text={label}>{link}</Tooltip> : link}</li>;
}

function Version() {
  const { t } = useTranslation();
  const { info } = useApi();
  if (!info?.version) return null;
  const update = isNewer(info.latestVersion, info.version);
  return (
    <li>
      <Link to="/settings/about" className={row}>
        <TagIcon aria-hidden />
        <span className="tabular">{info.version}</span>
        <span className="truncate text-xs text-ink-3">{update ? t('version.update', { version: info.latestVersion }) : info.latestVersion ? t('version.current') : ''}</span>
      </Link>
    </li>
  );
}

export function Sidebar({ collapsed, onCollapse }: { collapsed?: boolean; onCollapse?: () => void }) {
  const { t } = useTranslation();
  const { approvals } = useApi();
  const pending = approvals.filter((a) => a.status === 'pending').length;
  const hasLogin = useHasLogin();
  const Account = useIsTeam() ? AccountMenu : SignOut;
  const discoveries = useActivity(1).data?.newDiscoveries ?? 0;
  const counts: Record<string, { value: number; label: string }> = {
    '/reviews': { value: pending, label: `${pending} ${t('nav.pending')}` },
    '/logs': { value: discoveries, label: t('logs.discoveries.newCount', { count: discoveries }) },
  };
  return (
    <div className="flex h-full flex-col">
      <div className={cn('border-b border-line p-2', collapsed && 'px-1.5')}>
        <ProjectSwitcher collapsed={collapsed} />
      </div>
      <nav aria-label={t('nav.label')} className="flex-1 overflow-y-auto p-2">
        {NAVIGATION.map((group) => (
          <section key={group.label} className="mb-3" aria-label={t(group.label)}>
            {collapsed ? <hr className="mx-1 mb-2 border-line first:hidden" /> : <h2 className="px-2 pt-1 pb-1 text-xs text-ink-3">{t(group.label)}</h2>}
            <ul className="space-y-px">
              {group.items.map((section) => (
                <Item key={section.path} section={section} collapsed={collapsed} count={counts[section.path]} />
              ))}
            </ul>
          </section>
        ))}
      </nav>
      <div className={cn('flex items-end border-t border-line p-2', collapsed && 'justify-center')}>
        {!collapsed && (
          <ul className="min-w-0 flex-1 space-y-px">
            {hasLogin && (
              <li>
                <Account className={cn(row, 'w-full')} />
              </li>
            )}
            <Version />
            <li>
              <a href={DOCS_URL} target="_blank" rel="noopener noreferrer" className={row}>
                <BookOpenIcon aria-hidden />
                {t('nav.docs')}
              </a>
            </li>
            <li>
              <a href={SUPPORT_URL} target="_blank" rel="noopener noreferrer" className={row}>
                <HeartIcon aria-hidden />
                {t('support.project')}
              </a>
            </li>
          </ul>
        )}
        {onCollapse && (
          <IconButton label={t(collapsed ? 'nav.expand' : 'nav.collapse')} aria-expanded={!collapsed} onClick={onCollapse} className="aria-expanded:bg-transparent aria-expanded:hover:bg-hover">
            <ChevronDoubleLeftIcon className={cn('rtl:rotate-180', collapsed && 'rotate-180 rtl:rotate-0')} />
          </IconButton>
        )}
      </div>
    </div>
  );
}
