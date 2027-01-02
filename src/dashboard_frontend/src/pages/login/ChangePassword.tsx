import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../api/AuthProvider';
import { useNotifications } from '../../notifications/NotificationProvider';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { HiddenUsername, MIN_PASSWORD_LENGTH, PasswordField, Problem, sendOnce, useProblem } from './fields';

/** Until then, the page does not believe that it is signed out. Shorter than RENEWED_MS in accounts.ts. */
const MAX_WAIT_MS = 30_000;

/** For somebody who knows the current one. Everywhere else, it ends the sessions. */
export function ChangePassword({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const { toast } = useNotifications();
  const { session, renewSession } = useAuth();
  const problem = useProblem();
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ current?: string; password?: string; other?: string }>({});
  const field = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) return;
    setCurrent('');
    setPassword('');
    setErrors({});
  }, [open]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < MIN_PASSWORD_LENGTH) return setErrors({ password: t('login.tooShort', { min: MIN_PASSWORD_LENGTH }) });
    setErrors({});
    setBusy(true);
    const res = await renewSession(sendOnce('password', { current, password }, 'POST', AbortSignal.timeout(MAX_WAIT_MS)));
    setBusy(false);
    if (res?.status === 401) {
      setErrors({ current: t('login.wrong') });
      return field.current?.focus();
    }
    if (!res?.ok) return setErrors({ other: problem(res) });
    toast({ tone: 'success', message: t('login.changed') });
    onClose();
  };
  return (
    <Dialog open={open} onClose={onClose} title={t('login.change')} description={t('login.changeHint')}>
      {open && (
        <form noValidate onSubmit={(e) => void save(e)} className="space-y-4">
          <Problem text={errors.other} />
          <HiddenUsername value={session!.username} />
          <PasswordField label={t('login.current')} value={current} onChange={setCurrent} error={errors.current} input={field} />
          <PasswordField isNew label={t('login.new')} hint={t('login.passwordHint', { min: MIN_PASSWORD_LENGTH })} error={errors.password} value={password} onChange={setPassword} />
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
