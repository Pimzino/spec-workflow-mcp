import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { PlusIcon } from '@heroicons/react/24/outline';
import { type Session, useAuth, useIsTeam, useMay } from '../../api/AuthProvider';
import { getJson, send } from '../../api/client';
import { cn } from '../../lib/cn';
import { useNotifications } from '../../notifications/NotificationProvider';
import { DataTable, FILL } from '../../table/DataTable';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { ErrorState, SkeletonRows, WrappedCommand } from '../../ui/states';
import { Time } from '../../ui/Time';
import { TOOLS, withAddress, withToken } from '../connect/tools';
import { NewTokenForm } from '../login/NewTokenForm';

interface Token {
  id: string;
  name: string;
  hint: string;
  createdAt: string;
  lastUsedAt: string | null;
  owner: string;
  paused: boolean;
  method: Session['method'];
}

const code = { code: <code className="font-mono text-sm" /> };

function Created({ heading }: { heading: RefObject<HTMLHeadingElement | null> }) {
  const { t } = useTranslation();
  const { newToken } = useAuth();
  if (!newToken) return null;
  const [claudeCode] = TOOLS;
  return (
    <section aria-label={t('tokens.created', { name: newToken.name })} className="space-y-3 rounded-panel border border-line bg-paper p-4">
      <div>
        <h3 ref={heading} tabIndex={-1} className="font-medium wrap-anywhere outline-none">{t('tokens.created', { name: newToken.name })}</h3>
        <p className="text-ink-2">{t('tokens.copyNow')}</p>
      </div>
      <WrappedCommand text={newToken.token} what={t('tokens.one')} label={t('ui.copy')} />
      <p>{t('tokens.claudeCode')}</p>
      <WrappedCommand text={withToken(withAddress(claudeCode!.setup), newToken.token)} what="Claude Code" />
      <p className="text-ink-3">
        <Trans i18nKey="tokens.otherTools" components={{ a: <Link to="/connect" className="text-ink-2 underline underline-offset-4 hover:text-ink" /> }} />
      </p>
    </section>
  );
}

/** What agents use instead of the password. */
export function Tokens() {
  const { t } = useTranslation();
  const { toast } = useNotifications();
  const { newToken, setNewToken } = useAuth();
  const isAdmin = useMay('admin');
  const isTeam = useIsTeam();
  const [tokens, setTokens] = useState<Token[]>();
  const [error, setError] = useState<string>();
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<Token | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () => getJson<Token[]>('/api/auth/tokens').then(
      (list) => {
        setTokens(list);
        setError(undefined);
      },
      (problem) => setError(String(problem)),
    ),
    [],
  );
  useEffect(() => void load(), [load, newToken]);
  const heading = useRef<HTMLHeadingElement>(null);
  // It is shown only once, so nobody should miss it. Here, because the dialog gives the focus back to its button first.
  useEffect(() => heading.current?.focus(), [newToken]);

  const revoke = async () => {
    setBusy(true);
    const { id, name, hint } = revoking!;
    const result = await send('DELETE', `/api/auth/tokens/${encodeURIComponent(id)}`);
    setBusy(false);
    setRevoking(null);
    if (!result.ok) return toast({ tone: 'error', message: t('tokens.revokeFailed', { name }), detail: result.error });
    if (newToken?.token.endsWith(hint)) setNewToken(null);
    await load();
  };

  return (
    <>
      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-[32rem]">
            <h2 className="text-lg font-medium">{t('prefs.section.tokens')}</h2>
            <p className="mt-0.5 text-ink-2">
              <Trans i18nKey="tokens.intro" components={code} /> {isTeam && t(isAdmin ? 'tokens.everybody' : 'tokens.listed')}
            </p>
          </div>
          <Button variant="primary" icon={<PlusIcon className="size-4" />} onClick={() => setCreating(true)}>
            {t('tokens.new')}
          </Button>
        </div>
        <Created heading={heading} />
        {error && <ErrorState title={t('ui.loadFailed')} detail={error} onRetry={() => void load()} />}
        {!tokens && !error && <SkeletonRows rows={2} />}
        {tokens && (
          <DataTable
            label={t('prefs.section.tokens')}
            rows={tokens}
            rowId={(token) => token.id}
            empty={<p className="px-4 py-3 text-ink-3">{t('tokens.none')}</p>}
            columns={[
              {
                id: 'name',
                header: t('tokens.name'),
                phone: true,
                className: cn(FILL, 'min-w-24'),
                cell: (token) => (
                  <span className="block py-1.5">
                    <span className="block truncate max-md:whitespace-normal">{token.name}</span>
                    <code className="text-xs text-ink-3">swm_…{token.hint}</code>
                    {token.paused && <span className="block text-xs text-warn max-md:whitespace-normal">{t(token.method === 'ad' ? 'tokens.pausedDirectory' : 'tokens.paused', { name: token.owner })}</span>}
                    {isAdmin && isTeam && <bdi className="block text-xs text-ink-2 max-md:whitespace-normal md:hidden">{token.owner}</bdi>}
                  </span>
                ),
              },
              ...(isAdmin && isTeam ? [{ id: 'owner', header: t('tokens.owner'), className: 'max-w-48 truncate text-ink-2', cell: (token: Token) => <bdi>{token.owner}</bdi> }] : []),
              { id: 'created', header: t('tokens.createdAt'), className: 'text-ink-2', cell: (token) => <Time at={token.createdAt} /> },
              { id: 'used', header: t('tokens.lastUsed'), phone: true, className: 'text-ink-2', cell: (token) => (token.lastUsedAt ? <Time at={token.lastUsedAt} /> : t('tokens.never')) },
              {
                id: 'revoke',
                header: t('table.actions'),
                align: 'end',
                phone: true,
                cell: (token) => (
                  <Button variant="danger-quiet" size="sm" aria-label={t('tokens.revokeOf', { name: token.name })} onClick={() => setRevoking(token)}>
                    {t('tokens.revoke')}
                  </Button>
                ),
              },
            ]}
          />
        )}
      </div>
      <Dialog open={creating} onClose={() => setCreating(false)} title={t('tokens.new')}>
        <NewTokenForm onCreated={() => setCreating(false)} onCancel={() => setCreating(false)} />
      </Dialog>
      <Dialog
        open={revoking !== null}
        onClose={() => setRevoking(null)}
        title={t('tokens.revokeTitle', { name: revoking?.name })}
        description={t('tokens.revokeBody')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRevoking(null)}>
              {t('ui.cancel')}
            </Button>
            <Button variant="danger" loading={busy} onClick={() => void revoke()}>
              {t('tokens.revoke')}
            </Button>
          </>
        }
      />
    </>
  );
}
