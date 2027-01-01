import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth, type NewToken } from '../../api/AuthProvider';
import { Button } from '../../ui/Button';
import { Field, Input } from '../../ui/Field';
import { Confirm, isGiven, type Proof, useWrongProof } from './Confirm';
import { Problem, sendOnce, useProblem } from './fields';

/** Makes a token for one agent. */
export function NewTokenForm({ suggestion = '', wide, onCreated, onCancel }: { suggestion?: string; wide?: boolean; onCreated?: () => void; onCancel?: () => void }) {
  const { t } = useTranslation();
  const { setNewToken } = useAuth();
  const problem = useProblem();
  const wrongProof = useWrongProof();
  const [name, setName] = useState(suggestion);
  const [proof, setProof] = useState<Proof>({});
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<{ proof?: string; other?: string }>({});
  const create = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await sendOnce('tokens', { name: name.trim(), ...proof });
    setBusy(false);
    if (res?.ok) {
      setNewToken((await res.json()) as NewToken);
      return onCreated?.();
    }
    setErrors(res?.status === 401 ? { proof: wrongProof } : { other: problem(res) });
    if (proof.confirmation) setProof({});
  };
  return (
    <form noValidate onSubmit={(e) => void create(e)} className="space-y-4">
      <Problem text={errors.other} />
      <Field label={t('tokens.agentName')} hint={suggestion || wide ? undefined : t('tokens.agentNameHint')}>
        {(props) => <Input {...props} value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />}
      </Field>
      <Confirm hint={t('tokens.confirmHint')} error={errors.proof} proof={proof} onChange={setProof} />
      <div className="flex flex-wrap justify-end gap-2">
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            {t('ui.cancel')}
          </Button>
        )}
        <Button type="submit" variant="primary" loading={busy} disabled={!name.trim() || !isGiven(proof)} className={wide ? 'w-full' : undefined}>
          {t('tokens.create')}
        </Button>
      </div>
    </form>
  );
}
