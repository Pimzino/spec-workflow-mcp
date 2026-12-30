import type { ComponentType, SVGProps } from 'react';
import { NavLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AdjustmentsHorizontalIcon,
  ClipboardDocumentCheckIcon,
  Cog6ToothIcon,
  DocumentTextIcon,
  EyeIcon,
  HeartIcon,
  HomeIcon,
  QueueListIcon,
} from '@heroicons/react/24/outline';
import { useApi } from '../api/ApiProvider';
import { cn } from '../lib/cn';
import { Inbox } from '../notifications/Inbox';
import { Badge } from '../ui/StatusBadge';
import { ProjectSwitcher } from './ProjectSwitcher';

const SUPPORT_URL = 'https://buymeacoffee.com/pimzino';
const item = 'touch flex h-9 items-center gap-3 rounded-control px-2.5 text-ink-2 transition-colors duration-150 hover:bg-hover hover:text-ink [&>svg]:size-[1.125rem]';

function NavItem({ to, icon: Icon, label, count }: { to: string; icon: ComponentType<SVGProps<SVGSVGElement>>; label: string; count?: number }) {
  const { t } = useTranslation();
  return (
    <li>
      <NavLink to={to} end={to === '/'} className={({ isActive }) => cn(item, isActive && 'bg-hover font-medium text-ink')}>
        <Icon aria-hidden />
        <span className="flex-1">{label}</span>
        {Boolean(count) && (
          <Badge needsYou>
            {count}
            <span className="sr-only"> {t('nav.waiting')}</span>
          </Badge>
        )}
      </NavLink>
    </li>
  );
}

export function Sidebar({ inDrawer }: { inDrawer?: boolean }) {
  const { t } = useTranslation();
  const { approvals } = useApi();
  return (
    <div className="flex h-full flex-col gap-4 p-3">
      <div className="flex items-center gap-1">
        <ProjectSwitcher />
        {!inDrawer && <Inbox />}
      </div>
      <nav aria-label={t('nav.label')} className="flex-1 overflow-y-auto">
        <ul className="space-y-0.5">
          <NavItem to="/" icon={HomeIcon} label={t('nav.overview')} />
          <NavItem to="/reviews" icon={EyeIcon} label={t('nav.reviews')} count={approvals.filter((a) => a.status === 'pending').length} />
          <NavItem to="/specs" icon={DocumentTextIcon} label={t('nav.specs')} />
          <NavItem to="/tasks" icon={ClipboardDocumentCheckIcon} label={t('nav.tasks')} />
          <NavItem to="/logs" icon={QueueListIcon} label={t('nav.logs')} />
          <NavItem to="/steering" icon={AdjustmentsHorizontalIcon} label={t('nav.steering')} />
        </ul>
      </nav>
      <ul className="space-y-0.5">
        <NavItem to="/settings" icon={Cog6ToothIcon} label={t('nav.settings')} />
        <li>
          <a href={SUPPORT_URL} target="_blank" rel="noopener noreferrer" className={item}>
            <HeartIcon aria-hidden />
            {t('support.project')}
          </a>
        </li>
      </ul>
    </div>
  );
}
