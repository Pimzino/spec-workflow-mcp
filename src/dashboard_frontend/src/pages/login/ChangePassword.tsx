import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../api/AuthProvider';
import { useNotifications } from '../../notifications/NotificationProvider';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { HiddenUsername, MIN_PASSWORD_LENGTH, PasswordField, Problem, sendOnce, useProblem } from './fields';

/** For somebody who knows the current one. Everywhere else, it ends the sessions. */
export function ChangePassword({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const { toast } = useNotifications();
  const { session } = useAuth();
  const problem = useProblem();
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>();
  const [tooShort, setTooShort] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) return;
    setCurrent('');
    setPassword('');
    setError(undefined);
    setTooShort(false);
  }, [open]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setError(undefined);
    setTooShort(password.length < MIN_PASSWORD_LENGTH);
    if (password.length < MIN_PASSWORD_LENGTH) return;
    setBusy(true);
    const res = await sendOnce('password', { current, password });
    setBusy(false);
    if (!res?.ok) return setError(res?.status === 401 ? t('login.wrong') : problem(res));
    toast({ tone: 'success', message: t('login.changed') });
    onClose();
  };
  return (
    <Dialog open={open} onClose={onClose} title={t('login.change')} description={t('login.changeHint')}>
      {open && (
        <form noValidate onSubmit={(e) => void save(e)} className="space-y-4">
          <Problem text={error} />
          <HiddenUsername value={session!.username} />
          <PasswordField label={t('login.current')} value={current} onChange={setCurrent} />
          <PasswordField isNew label={t('login.new')} hint={t('login.passwordHint', { min: MIN_PASSWORD_LENGTH })} error={tooShort ? t('login.tooShort', { min: MIN_PASSWORD_LENGTH }) : undefined} value={password} onChange={setPassword} />
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              {t('ui.cancel')}
            </Button>
            <Button type="submit" variant="primary" loading={busy} disabled={!current || !password}>
              {t('login.change')}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
