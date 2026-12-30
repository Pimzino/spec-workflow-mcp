import { useEffect, type ReactNode } from 'react';
import { useProjects } from '../api/ProjectProvider';
import { cn } from '../lib/cn';

/** One centred column with room around it. */
export function Page({ children, wide, className }: { children: ReactNode; wide?: boolean; className?: string }) {
  return (
    <div className={cn('mx-auto w-full px-4 py-6 sm:px-8 lg:py-10', wide ? 'max-w-6xl' : 'max-w-[60rem]', className)}>
      {children}
    </div>
  );
}

interface HeaderProps {
  title: string;
  /** Browser tab title when it should differ from the heading. */
  tab?: string;
  children?: ReactNode;
  actions?: ReactNode;
}

export function PageHeader({ title, tab, children, actions }: HeaderProps) {
  useDocumentTitle(tab ?? title);
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="min-w-0">
        <h1 className="text-2xl font-medium tracking-[-0.015em] text-balance">{title}</h1>
        {children && <p className="mt-1 text-ink-3">{children}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function useDocumentTitle(title: string) {
  const { currentProject } = useProjects();
  useEffect(() => {
    document.title = [title, currentProject?.projectName].filter(Boolean).join(' · ');
  }, [title, currentProject?.projectName]);
}
