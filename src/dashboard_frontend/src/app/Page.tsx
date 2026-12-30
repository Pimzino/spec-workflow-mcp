import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useProjects } from '../api/ProjectProvider';
import { cn } from '../lib/cn';

const ItemContext = createContext<{ item: string | null; setItem: (item: string | null) => void }>({ item: null, setItem: () => undefined });

/** The last part of the breadcrumb. A page about one thing names it with `useItemTitle`. */
export function ItemProvider({ children }: { children: ReactNode }) {
  const [item, setItem] = useState<string | null>(null);
  const value = useMemo(() => ({ item, setItem }), [item]);
  return <ItemContext.Provider value={value}>{children}</ItemContext.Provider>;
}

export const useItem = () => useContext(ItemContext).item;

export function useItemTitle(title: string | null) {
  const { setItem } = useContext(ItemContext);
  useEffect(() => {
    setItem(title);
    return () => setItem(null);
  }, [title, setItem]);
}

export function useDocumentTitle(title: string) {
  const { currentProject } = useProjects();
  useEffect(() => {
    document.title = [title, currentProject?.projectName, 'Spec Workflow'].filter(Boolean).join(' · ');
  }, [title, currentProject?.projectName]);
}

export function Page({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('mx-auto w-full max-w-[105rem] px-4 py-5 sm:px-6', className)}>{children}</div>;
}

interface HeaderProps {
  title: string;
  /** One factual line. */
  facts?: ReactNode;
  actions?: ReactNode;
}

/** Pass `facts` also while they load: their line stays reserved, so nothing jumps. */
export function PageHeader(props: HeaderProps) {
  const { title, facts, actions } = props;
  useDocumentTitle(title);
  return (
    <header className="mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-[-0.01em]">{title}</h1>
        {'facts' in props && <p className="tabular mt-0.5 min-h-[1lh] text-ink-3">{facts}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
