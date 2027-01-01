import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth, type NewToken } from '../../api/AuthProvider';
import { send } from '../../api/client';
import { Button } from '../../ui/Button';
import { Field, Input } from '../../ui/Field';

/** Makes a token for one agent. */
export function NewTokenForm({ suggestion = '', wide, onCreated, onCancel }: { suggestion?: string; wide?: boolean; onCreated?: () => void; onCancel?: () => void }) {
  const { t } = useTranslation();
  const { setNewToken } = useAuth();
  const [name, setName] = useState(suggestion);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const create = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const { data, error: problem } = await send<NewToken>('POST', '/api/auth/tokens', { name: name.trim() });
    setBusy(false);
    if (!data) return setError(problem);
    setNewToken(data);
    onCreated?.();
  };
  return (
    <form onSubmit={(e) => void create(e)} className="space-y-4">
      <Field label={t('tokens.agentName')} hint={suggestion || wide ? undefined : t('tokens.agentNameHint')} error={error}>
        {(props) => <Input {...props} value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />}
      </Field>
      <div className="flex flex-wrap justify-end gap-2">
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            {t('ui.cancel')}
          </Button>
        )}
        <Button type="submit" variant="primary" loading={busy} disabled={!name.trim()} className={wide ? 'w-full' : undefined}>
          {t('tokens.create')}
        </Button>
      </div>
    </form>
  );
}
