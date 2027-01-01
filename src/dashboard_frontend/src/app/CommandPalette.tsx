import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { MagnifyingGlassIcon } from '@heroicons/react/24/outline';
import { useApi } from '../api/ApiProvider';
import { DOCS, waitingReviews } from '../api/phases';
import { projectState, useProjects, type Project } from '../api/ProjectProvider';
import type { ProjectTask } from '../api/types';
import { LANGUAGES, LANGUAGE_WORDS, setLanguage } from '../i18n';
import { cn } from '../lib/cn';
import { Dialog } from '../ui/Dialog';
import { ProjectStateText } from '../ui/ProjectStateText';
import { SECTIONS } from './navigation';
import { useTheme } from './ThemeProvider';
import { useSwitchProject } from './useSwitchProject';

interface Command {
  id: string;
  label: string;
  hint?: string;
  /** In the place of the hint, but not searched and never cut off. */
  note?: ReactNode;
  /** Folder, on a line of its own and never cut off: it tells projects with the same name apart. Searched only in the list of projects. */
  path?: string;
  /** More words that find it. */
  keywords?: string;
  /** Language of the label, if it is not that of the page. */
  lang?: string;
  /** Goes into the search field instead of closing the search. Only offered while the field is empty. */
  fill?: string;
  run?: () => void;
}

const PER_GROUP = 6;

function useCommands(open: boolean) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { specs, approvals, getTasks } = useApi();
  const { projects, currentProject } = useProjects();
  const switchProject = useSwitchProject();
  const { resolved, setTheme } = useTheme();
  const [tasks, setTasks] = useState<ProjectTask[]>([]);

  useEffect(() => {
    if (open) void getTasks().then(setTasks, () => undefined); // the other groups still work
  }, [open, getTasks]);

  return useMemo(() => {
    const go = (to: string) => () => navigate(to);
    const seg = encodeURIComponent;
    const titles = new Map(specs.map((s) => [s.name, s.displayName]));
    const reviews = waitingReviews(approvals);
    const names = new Intl.DisplayNames(i18n.language, { type: 'language' });
    const englishNames = new Intl.DisplayNames('en', { type: 'language' });
    const isCurrent = (p: Project) => p.projectId === currentProject?.projectId;
    const others = projects.filter((p) => !isCurrent(p));
    const groups: { label: string; items: Command[]; showAll?: boolean; onlyFound?: boolean }[] = [
      { label: t('search.pages'), items: SECTIONS.map(({ path, label }) => ({ id: path, label: t(label), run: go(path) })).concat({ id: '/projects', label: t('projects.title'), run: go('/projects') }) },
      {
        label: t('search.actions'),
        items: [
          ...(reviews[0] ? [{ id: 'next-review', label: t('search.nextReview'), hint: reviews[0].title, run: go(`/reviews/${seg(reviews[0].id)}`) }] : []),
          // The space lets people type on to filter the projects or languages
          ...(others.length ? [{ id: 'project', label: t('search.switchProject'), hint: currentProject?.projectName, fill: `${t('search.switchProject')} ` }] : []),
          { id: 'theme', label: t(resolved === 'dark' ? 'search.useLight' : 'search.useDark'), run: () => setTheme(resolved === 'dark' ? 'light' : 'dark') },
          { id: 'language', label: t('search.changeLanguage'), hint: i18n.language === 'en' ? undefined : 'Language', fill: `${t('prefs.language')} ` },
        ],
      },
      {
        label: t('projects.title'),
        onlyFound: true,
        // The open one is last, so Enter switches
        items: (others.length ? [...others, ...projects.filter(isCurrent)] : []).map((p) => ({
          id: p.projectId,
          label: p.projectName,
          note: isCurrent(p) ? t('search.currentProject') : projectState(p) !== 'connected' && <ProjectStateText project={p} />,
          path: p.projectPath,
          keywords: `${t('projects.title')} ${t('search.switchProject')}`,
          run: () => void switchProject(p.projectId),
        })),
      },
      { label: t('nav.reviews'), items: reviews.map((a) => ({ id: a.id, label: a.title, hint: a.categoryName, run: go(`/reviews/${seg(a.id)}`) })) },
      { label: t('nav.specs'), onlyFound: true, items: specs.map((s) => ({ id: s.name, label: s.displayName, hint: s.name, run: go(`/specs/${seg(s.name)}`) })) },
      {
        label: t('search.documents'),
        onlyFound: true,
        items: specs.flatMap((s) =>
          DOCS.filter((doc) => s.phases?.[doc]?.exists).map((doc) => ({
            id: `${s.name}/${doc}`,
            label: `${s.displayName}: ${t(`phase.${doc}`)}`,
            run: go(`/specs/${seg(s.name)}/${doc}`),
          })),
        ),
      },
      {
        label: t('nav.tasks'),
        onlyFound: true,
        items: tasks.map((task) => ({
          id: `${task.specName}#${task.id}`,
          label: `${task.id}. ${task.description}`,
          hint: titles.get(task.specName) ?? task.specName,
          run: go(`/tasks?spec=${seg(task.specName)}&task=${seg(task.id)}`),
        })),
      },
      {
        label: t('prefs.language'),
        onlyFound: true,
        showAll: true,
        items: Object.entries(LANGUAGES).map(([code, name]) => ({
          id: code,
          label: name,
          lang: code,
          hint: code === i18n.language ? t('prefs.currentLanguage') : names.of(code),
          keywords: `${englishNames.of(code)} ${LANGUAGE_WORDS} ${t('search.changeLanguage')}`,
          run: () => void setLanguage(code),
        })),
      },
    ];
    return groups;
  }, [t, i18n.language, navigate, specs, approvals, tasks, projects, currentProject, switchProject, resolved, setTheme]);
}

/** Ctrl or Cmd + K. Every word has to match, in any order. */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const id = useId();
  const groups = useCommands(open);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  // Before the dialog gets the focus, or a key typed at once brings the old text back
  useLayoutEffect(() => {
    if (open) setQuery('');
    setActive(0);
  }, [open]);

  // Folders share words such as the user name. Outside the list of projects they would push everything else down
  const isProjectList = query.toLowerCase().startsWith(t('search.switchProject').toLowerCase());
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => !(words.length && item.fill) && words.every((w) => `${item.label} ${item.hint ?? ''} ${(isProjectList && item.path) || ''} ${item.keywords ?? ''}`.toLowerCase().includes(w))),
    }))
    // Without a query only pages, actions and waiting reviews are useful. The rest would be noise.
    .filter((group) => group.items.length && (words.length || !group.onlyFound))
    .map((group) => ({ ...group, items: group.showAll || isProjectList ? group.items : group.items.slice(0, PER_GROUP) }));
  const flat = shown.flatMap((group) => group.items);
  const current = Math.min(active, flat.length - 1);

  const run = (command: Command | undefined) => {
    if (!command) return;
    if (command.fill) {
      setQuery(command.fill);
      setActive(0);
      input.current?.focus(); // a click takes the focus away
      return;
    }
    onClose();
    command.run?.();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') setActive((current + 1) % flat.length);
    else if (e.key === 'ArrowUp') setActive((current - 1 + flat.length) % flat.length);
    else if (e.key === 'Enter' && !e.nativeEvent.isComposing) run(flat[current]);
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }, [current]);

  let index = -1;
  return (
    <Dialog open={open} onClose={onClose} title={t('search.open')} hideTitle width="38rem" bodyClassName="p-0" top>
      <div className="flex items-center gap-2.5 border-b border-line px-4">
        <MagnifyingGlassIcon className="size-4 shrink-0 text-ink-3" aria-hidden />
        <input
          ref={input}
          role="combobox"
          aria-label={t('search.open')}
          aria-expanded
          aria-controls={`${id}l`}
          aria-activedescendant={flat.length ? `${id}${current}` : undefined}
          placeholder={t('search.placeholder')}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          className="h-11 flex-1 bg-transparent text-base placeholder:text-ink-3 focus-visible:outline-none"
        />
      </div>
      <div ref={list} id={`${id}l`} role="listbox" aria-label={t('search.results')} className="h-96 max-h-[60dvh] overflow-y-auto p-1.5">
        {shown.map((group) => (
          <div key={group.label} role="group" aria-label={group.label}>
            <p aria-hidden className="px-2.5 pt-2 pb-1 text-xs text-ink-3">
              {group.label}
            </p>
            {group.items.map((item) => {
              const at = ++index;
              const quiet = at === current ? 'opacity-75' : 'text-ink-3';
              return (
                <div
                  key={item.id}
                  id={`${id}${at}`}
                  role="option"
                  aria-selected={at === current}
                  onPointerMove={() => setActive(at)}
                  onClick={() => run(item)}
                  className={cn('cursor-pointer rounded-control px-2.5', at === current && 'bg-ink text-on-ink')}
                >
                  <div className="flex min-h-8 items-center gap-3">
                    <span lang={item.lang} className="truncate">
                      {item.label}
                    </span>
                    {item.hint && <span className={cn('ms-auto max-w-[45%] truncate text-xs', quiet)}>{item.hint}</span>}
                    {item.note && <span className={cn('ms-auto shrink-0 text-xs', quiet)}>{item.note}</span>}
                  </div>
                  {item.path && (
                    <div className={cn('-mt-1.5 pb-1.5 font-mono text-xs wrap-anywhere', quiet)}>
                      <bdi dir="ltr">
                        {item.path.split(/(?<=[\\/])/).map((part, i) => (
                          <Fragment key={i}>
                            {part}
                            <wbr />
                          </Fragment>
                        ))}
                      </bdi>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}
        {flat.length === 0 && <p className="px-2.5 py-6 text-center text-ink-3">{t('search.none')}</p>}
      </div>
    </Dialog>
  );
}
