import type { ComponentType, SVGProps } from 'react';
import {
  AdjustmentsVerticalIcon,
  ArrowPathIcon,
  ClipboardDocumentCheckIcon,
  ClockIcon,
  Cog6ToothIcon,
  DocumentTextIcon,
  EyeIcon,
  LinkIcon,
  QueueListIcon,
  Squares2X2Icon,
} from '@heroicons/react/24/outline';

export interface Section {
  path: string;
  label: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
}

/** The single list behind the sidebar, the breadcrumb and the search. */
export const NAVIGATION: { label: string; items: Section[] }[] = [
  {
    label: 'nav.groups.work',
    items: [
      { path: '/', label: 'nav.overview', icon: Squares2X2Icon },
      { path: '/reviews', label: 'nav.reviews', icon: EyeIcon },
      { path: '/specs', label: 'nav.specs', icon: DocumentTextIcon },
      { path: '/tasks', label: 'nav.tasks', icon: ClipboardDocumentCheckIcon },
    ],
  },
  {
    label: 'nav.groups.records',
    items: [
      { path: '/logs', label: 'nav.logs', icon: QueueListIcon },
      { path: '/activity', label: 'nav.activity', icon: ClockIcon },
    ],
  },
  {
    label: 'nav.groups.configure',
    items: [
      { path: '/steering', label: 'nav.steering', icon: AdjustmentsVerticalIcon },
      { path: '/automation', label: 'nav.automation', icon: ArrowPathIcon },
      { path: '/connect', label: 'nav.connect', icon: LinkIcon },
      { path: '/settings', label: 'nav.settings', icon: Cog6ToothIcon },
    ],
  },
];

export const SECTIONS = NAVIGATION.flatMap((group) => group.items);

export const sectionOf = (pathname: string) =>
  SECTIONS.find(({ path }) => (path === '/' ? pathname === '/' : pathname === path || pathname.startsWith(`${path}/`)));
