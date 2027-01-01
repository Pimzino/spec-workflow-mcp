import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { ArrowTopRightOnSquareIcon, ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import { useAuth, useHasLogin, type Session } from '../../api/AuthProvider';
import { send } from '../../api/client';
import { cn } from '../../lib/cn';
import { authCommands, LOGIN_HELP_URL } from '../../lib/links';
import { Button } from '../../ui/Button';
import { frame } from '../../ui/Panel';
import { WrappedCommand } from '../../ui/states';
import { useStartAtLogin } from '../connect/useStartAtLogin';
import { ChangePassword } from '../login/ChangePassword';

type Mode = Session['mode'];
const code = { code: <code className="font-mono text-sm" /> };

function About({ mode, inUse }: { mode: Mode; inUse?: boolean }) {
  const { t } = useTranslation();
  return (
    <span className="min-w-0">
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-medium">{t(`loginSettings.modes.${mode}.name`)}</span>
        <span className="text-ink-3">{t(`loginSettings.modes.${mode}.for`)}</span>
        {inUse && <span className="rounded-[4px] border border-line bg-hover px-1.5 text-xs leading-5">{t('loginSettings.inUse')}</span>}
      </span>
      <span className="mt-0.5 block text-ink-2">{t(`loginSettings.modes.${mode}.what`)}</span>
    </span>
  );
}

/** Turning a login on is safe from anywhere in the page. Turning it off needs the computer itself. */
function Choose() {
  const { t } = useTranslation();
  const { reload } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>('off');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const turnOn = async () => {
    setBusy(true);
    const result = await send('POST', '/api/auth/mode', { mode });
    setBusy(false);
    if (!result.ok) return setError(result.error);
    navigate('/', { replace: true });
    await reload();
  };
  return (
    <>
      <fieldset className={frame}>
        <legend className="sr-only">{t('prefs.section.login')}</legend>
        {(['off', 'password', 'accounts'] as const).map((id) => (
          <label key={id} className={cn('flex items-start gap-3 border-b border-line px-4 py-3 last:border-b-0 has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-ring', mode === id && 'bg-hover')}>
            <input type="radio" name="login" value={id} checked={mode === id} onChange={() => setMode(id)} className="mt-0.5 size-4 shrink-0 accent-ink outline-none" />
            <About mode={id} inUse={id === 'off'} />
          </label>
        ))}
      </fieldset>
      <p className="text-ink-3">
        <Trans i18nKey="loginSettings.external" components={code} />
      </p>
      {mode !== 'off' && (
        <>
          <div className={cn(frame, 'flex items-start gap-2.5 px-4 py-3')}>
            <ExclamationTriangleIcon className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden />
            <div>
              <p className="font-medium">{t(mode === 'accounts' ? 'loginSettings.lockTeam' : 'loginSettings.lock')}</p>
              <p className="mt-1 text-ink-2">
                <Trans i18nKey="loginSettings.agentsHint" components={code} />
              </p>
            </div>
          </div>
          {error && (
            <p role="alert" className="whitespace-pre-line text-bad">
              {error}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button onClick={() => setMode('off')}>{t('ui.cancel')}</Button>
            <Button variant="primary" loading={busy} onClick={() => void turnOn()}>
              {t(mode === 'accounts' ? 'loginSettings.turnOnTeam' : 'loginSettings.turnOn')}
            </Button>
          </div>
        </>
      )}
    </>
  );
}

export function Login() {
  const { t } = useTranslation();
  const { mode, fixed } = useAuth().session!;
  const hasLogin = useHasLogin();
  const startAtLogin = useStartAtLogin();
  const [changing, setChanging] = useState(false);
  const canChoose = mode === 'off' && !fixed;
  const way = startAtLogin && (startAtLogin.on === null ? 'docker' : startAtLogin.on ? 'login' : 'terminal');
  const other = mode === 'accounts' ? 'password' : 'accounts';
  return (
    <>
      <div className="space-y-4">
        <div>
          <h2 className="text-lg font-medium">{t('prefs.section.login')}</h2>
          <p className="mt-0.5 max-w-[32rem] text-ink-2">{t(mode === 'password' ? 'loginSettings.introOn' : mode === 'accounts' ? 'loginSettings.introTeam' : 'loginSettings.intro')}</p>
        </div>
        {canChoose ? (
          <Choose />
        ) : (
          <>
            <div className={cn(frame, 'px-4 py-3')}>
              <About mode={mode} inUse />
            </div>
            {hasLogin && <Button onClick={() => setChanging(true)}>{t('login.change')}</Button>}
            {fixed && (
              <p>
                <Trans i18nKey="loginSettings.fixed" components={code} />
              </p>
            )}
            {hasLogin && way && (
              <>
                {/* In Docker, going back to a password takes several steps. They are in the help. */}
                {(way !== 'docker' || other === 'accounts') && (
                  <div className="space-y-2">
                    <p>{t(mode === 'accounts' ? 'loginSettings.toPassword' : 'loginSettings.toAccounts')}</p>
                    <WrappedCommand text={authCommands(other)[way]} what={t(`loginSettings.modes.${other}.name`)} />
                  </div>
                )}
                <div className="space-y-2">
                  <p>{t('loginSettings.turnOff')}</p>
                  <WrappedCommand text={authCommands('off')[way]} what={t('loginSettings.modes.off.name')} />
                </div>
              </>
            )}
          </>
        )}
        <a href={LOGIN_HELP_URL} target="_blank" rel="noopener noreferrer" className="touch inline-flex items-center gap-1.5 text-ink-2 underline underline-offset-4 hover:text-ink">
          {t('loginSettings.help')}
          <ArrowTopRightOnSquareIcon className="size-3.5" aria-hidden />
        </a>
      </div>
      <ChangePassword open={changing} onClose={() => setChanging(false)} />
    </>
  );
}
