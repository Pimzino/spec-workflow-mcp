import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { XMarkIcon } from '@heroicons/react/24/outline';
import { useMedia } from '../lib/useMedia';
import { useShortcuts } from '../lib/useShortcuts';
import { Drawer } from './Dialog';
import { IconButton } from './IconButton';

interface Props {
  /** The page. It keeps its own scroll position while the panel opens and closes. */
  children: ReactNode;
  /** Null closes the panel. */
  panel: { title: string; content: ReactNode; actions?: ReactNode } | null;
  onClose: () => void;
}

/** Details next to a list. On small screens they slide over it. */
export function WithSidePanel({ children, panel, onClose }: Props) {
  const { t } = useTranslation();
  const beside = useMedia('(min-width: 1180px)');
  useShortcuts(panel && beside ? { Escape: onClose } : {});
  return (
    <div className="flex h-full">
      <div className="min-w-0 flex-1 overflow-y-auto">{children}</div>
      {panel && beside && (
        <aside aria-label={panel.title} className="flex w-96 shrink-0 flex-col border-s border-line">
          <header className="flex min-h-11 shrink-0 items-center gap-2 border-b border-line py-1.5 ps-4 pe-2">
            <h2 title={panel.title} className="min-w-0 flex-1 truncate font-medium">
              {panel.title}
            </h2>
            {panel.actions}
            <IconButton label={t('ui.close')} onClick={onClose}>
              <XMarkIcon />
            </IconButton>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto">{panel.content}</div>
        </aside>
      )}
      <Drawer open={Boolean(panel) && !beside} onClose={onClose} title={panel?.title ?? ''} width="26rem" bodyClassName="px-0">
        {panel?.actions && <div className="flex gap-2 px-4 pb-3">{panel.actions}</div>}
        {panel?.content}
      </Drawer>
    </div>
  );
}

/** A block inside a panel. */
export function PanelSection({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="border-b border-line px-4 py-3 last:border-b-0">
      {title && <h3 className="mb-1.5 text-xs text-ink-3">{title}</h3>}
      {children}
    </section>
  );
}
