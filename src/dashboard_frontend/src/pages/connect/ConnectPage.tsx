import { NavLink, Navigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowTopRightOnSquareIcon } from '@heroicons/react/24/outline';
import { Page, PageHeader } from '../../app/Page';
import { cn } from '../../lib/cn';
import { CopyButton } from '../../ui/CopyButton';
import { frame, Panel } from '../../ui/Panel';
import { Command } from '../../ui/states';
import { TOOLS, withAddress } from './tools';
import { START_AT_LOGIN, useStartAtLogin } from './useStartAtLogin';

function Setup({ tool: { id, name, kind, caption, setup, docs } }: { tool: (typeof TOOLS)[number] }) {
  const { t, i18n } = useTranslation();
  const text = withAddress(setup);
  const note = `connect.notes.${id}`;
  return (
    <Panel title={name}>
      <div className={cn(frame, 'space-y-3 p-4')}>
        <p>{t(kind === 'command' || kind === 'file' ? `connect.${kind}` : `connect.steps.${id}`)}</p>
        {kind === 'command' ? (
          <Command text={text} />
        ) : (
          <div dir="ltr" className="overflow-clip rounded-control border border-line bg-canvas">
            <div className="flex items-center justify-between gap-3 border-b border-line py-1 ps-3 pe-1">
              <code className="min-w-0 font-mono text-xs break-all text-ink-2">{caption}</code>
              <CopyButton text={text} label={t('ui.copy')} />
            </div>
            <pre tabIndex={0} role="region" aria-label={t('connect.setup', { name })} className="overflow-x-auto px-3 py-2.5 font-mono text-sm leading-relaxed focus-visible:-outline-offset-2">
              {text}
            </pre>
          </div>
        )}
        {i18n.exists(note) && <p>{t(note)}</p>}
        {kind !== 'stdio' && <p>{t('connect.after')}</p>}
        <a href={docs} target="_blank" rel="noopener noreferrer" className="touch inline-flex items-center gap-1.5 text-ink-2 underline underline-offset-4 hover:text-ink">
          {t('connect.docs', { name })}
          <ArrowTopRightOnSquareIcon className="size-3.5" aria-hidden />
        </a>
      </div>
    </Panel>
  );
}

function StartAtLogin() {
  const { t } = useTranslation();
  const state = useStartAtLogin();
  if (!state) return null;
  return (
    <Panel title={t('connect.login.title')}>
      <div className={cn(frame, 'space-y-3 p-4')}>
        <p>{t(`connect.login.${state.on === null ? 'unavailable' : state.on ? 'on' : 'off'}`)}</p>
        {state.on === false && <Command text={`${START_AT_LOGIN} on${state.port === 5000 ? '' : ` --port ${state.port}`}`} />}
        {state.on && (
          <>
            <p>{t('connect.login.turnOff')}</p>
            <Command text={`${START_AT_LOGIN} off`} />
          </>
        )}
      </div>
    </Panel>
  );
}

/** How to add this server to each AI tool, with the address it really has. */
export default function ConnectPage() {
  const { t } = useTranslation();
  const { tool: id = TOOLS[0]!.id } = useParams();
  const active = TOOLS.find((tool) => tool.id === id);
  if (!active) return <Navigate to="/connect" replace />;
  return (
    <Page>
      <PageHeader title={t('connect.title')} facts={t('connect.intro')} />
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-x-8 gap-y-5 md:grid-cols-[11rem_minmax(0,48rem)]">
        <nav aria-label={t('connect.tools')}>
          <ul className="flex flex-wrap gap-1 md:block md:space-y-px">
            {TOOLS.map((tool) => (
              <li key={tool.id}>
                <NavLink
                  to={`/connect/${tool.id}`}
                  aria-current={tool === active ? 'page' : undefined}
                  className={cn('touch flex h-8 items-center rounded-control px-2.5 whitespace-nowrap text-ink-2 hover:bg-hover hover:text-ink', tool === active && 'bg-hover font-medium text-ink')}
                >
                  {tool.name}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="min-w-0 space-y-5">
          <Setup key={active.id} tool={active} />
          <StartAtLogin />
        </div>
      </div>
    </Page>
  );
}
