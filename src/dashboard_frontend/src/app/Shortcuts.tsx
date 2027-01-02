import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { useMay } from '../api/AuthProvider';
import { useShortcuts } from '../lib/useShortcuts';
import { Dialog } from '../ui/Dialog';
import { Kbd } from '../ui/Kbd';

const HelpContext = createContext<() => void>(() => undefined);
export const useShortcutHelp = () => useContext(HelpContext);

/** Only for people who may decide. */
const DECISIONS = ['shortcuts.comment', 'review.approve', 'review.requestChanges', 'review.reject'];

const SHEET: { title: string; rows: [keys: string, label: string][] }[] = [
  {
    title: 'shortcuts.review',
    rows: [
      ['j k', 'shortcuts.block'],
      ['c', 'shortcuts.comment'],
      ['n p', 'shortcuts.nextComment'],
      ['a', 'review.approve'],
      ['r', 'review.requestChanges'],
      ['x', 'review.reject'],
      ['1 2 3 4', 'shortcuts.views'],
      ['[ ]', 'shortcuts.nextReview'],
    ],
  },
  {
    title: 'shortcuts.everywhere',
    rows: [
      ['g o', 'nav.overview'],
      ['g r', 'nav.reviews'],
      ['g s', 'nav.specs'],
      ['g t', 'nav.tasks'],
      ['g l', 'nav.logs'],
      ['/', 'shortcuts.search'],
      ['?', 'shortcuts.title'],
    ],
  },
];

export function ShortcutsProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const mayDecide = useMay('reviewer');
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => setOpen(false), [pathname]);
  useShortcuts({
    'g o': () => navigate('/'),
    'g r': () => navigate('/reviews'),
    'g s': () => navigate('/specs'),
    'g t': () => navigate('/tasks'),
    'g l': () => navigate('/logs'),
    '/': () => document.querySelector<HTMLElement>('[data-search]')?.focus(),
    '?': () => setOpen(true),
  });
  return (
    <HelpContext.Provider value={() => setOpen(true)}>
      {children}
      <Dialog open={open} onClose={() => setOpen(false)} title={t('shortcuts.title')} width="44rem">
        <div className="grid gap-x-10 gap-y-6 pt-2 sm:grid-cols-2">
          {SHEET.map((group) => (
            <section key={group.title}>
              <h3 className="mb-2 text-sm text-ink-3">{t(group.title)}</h3>
              <dl className="space-y-2">
                {group.rows.filter(([, label]) => mayDecide || !DECISIONS.includes(label)).map(([keys, label]) => (
                  <div key={keys} className="flex items-center justify-between gap-4">
                    <dt>{t(label)}</dt>
                    <dd className="flex gap-1">
                      {keys.split(' ').map((key) => (
                        <Kbd key={key}>{key}</Kbd>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </Dialog>
    </HelpContext.Provider>
  );
}
