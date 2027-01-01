import { NavLink, Navigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowTopRightOnSquareIcon } from '@heroicons/react/24/outline';
import { useAuth, useHasLogin, useMay } from '../../api/AuthProvider';
import { Page, PageHeader } from '../../app/Page';
import { cn } from '../../lib/cn';
import { Button } from '../../ui/Button';
import { CopyButton } from '../../ui/CopyButton';
import { frame, Panel } from '../../ui/Panel';
import { NewTokenForm } from '../login/NewTokenForm';
import { TOOLS, withAddress, withToken } from './tools';
import { START_AT_LOGIN, useStartAtLogin } from './useStartAtLogin';

/** Long lines wrap, so everything can be checked before it is pasted. */
function Copyable({ caption, text, what }: { caption: string; text: string; what: string }) {
  const { t } = useTranslation();
  return (
    <div dir="ltr" className="overflow-clip rounded-control border border-line bg-canvas">
      <div className="flex items-center justify-between gap-3 border-b border-line py-1 ps-3 pe-1">
        <code className="min-w-0 font-mono text-sm break-all">{caption}</code>
        <CopyButton text={text} label={t('ui.copy')} what={what} />
      </div>
      <pre className="px-3 py-2.5 font-mono text-sm leading-relaxed break-words whitespace-pre-wrap">{text}</pre>
    </div>
  );
}

/** With a login, each agent needs a token. Until there is one, the setup shows where it goes. */
function TokenStep({ name }: { name: string }) {
  const { t } = useTranslation();
  const { newToken } = useAuth();
  const isAdmin = useMay('admin');
  if (newToken) {
    return (
      <p role="status" className="rounded-control bg-hover px-3 py-2 wrap-anywhere">
        {t('connect.token.added', { name: newToken.name })} {t('tokens.copyNow')}
      </p>
    );
  }
  return (
    <div className="space-y-3 rounded-control bg-hover px-3 py-3">
      <p>{t('connect.token.needed', { name })} {!isAdmin && t('tokens.listed')}</p>
      <NewTokenForm key={name} suggestion={name} />
    </div>
  );
}

function Setup({ tool: { id, name, kind, caption, setup, docs } }: { tool: (typeof TOOLS)[number] }) {
  const { t, i18n } = useTranslation();
  const { newToken, setNewToken } = useAuth();
  const needsToken = useHasLogin() && kind !== 'stdio';
  const cannotConnect = !useMay('reviewer') && needsToken;
  const text = withAddress(setup);
  const steps = `connect.steps.${id}`;
  const note = `connect.notes.${id}`;
  return (
    <Panel title={name}>
      <div className={cn(frame, 'space-y-3 p-4')}>
        {cannotConnect ? (
          <p>{t('connect.token.viewer')}</p>
        ) : (
          <>
            {needsToken && <TokenStep name={name} />}
            <p>{i18n.exists(steps) ? t(steps) : t(kind === 'command' ? 'connect.command' : 'connect.file')}</p>
            {kind === 'stdio' && (
              <ol className="list-decimal space-y-1 ps-5">
                {['open', 'path', 'restart'].map((step) => (
                  <li key={step}>{t(`connect.desktop.${step}`)}</li>
                ))}
              </ol>
            )}
            <Copyable caption={kind === 'command' ? t('connect.terminal') : caption} text={needsToken ? withToken(text, newToken?.token ?? 'YOUR_TOKEN') : text} what={t('connect.setup', { name })} />
            {needsToken && newToken && (
              <Button size="sm" variant="ghost" onClick={() => setNewToken(null)}>
                {t('connect.token.another')}
              </Button>
            )}
            {caption.startsWith('~') && id !== 'devin-desktop' && <p>{t('connect.home')}</p>}
            {i18n.exists(note) && <p>{t(note)}</p>}
            {kind !== 'stdio' && <p>{t('connect.after', { name })}</p>}
          </>
        )}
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
        {state.on && <p>{t('connect.login.turnOff')}</p>}
        {state.on !== null && (
          <Copyable
            caption={t('connect.terminal')}
            text={state.on ? `${START_AT_LOGIN} off` : `${START_AT_LOGIN} on${state.port === 5000 ? '' : ` --port ${state.port}`}`}
            what={t('connect.login.title')}
          />
        )}
      </div>
    </Panel>
  );
}

/** How to add this server to each AI tool, with the address it really has. */
export default function ConnectPage() {
  const { t } = useTranslation();
  const isAdmin = useMay('admin');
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
          {isAdmin && <StartAtLogin />}
        </div>
      </div>
    </Page>
  );
}
