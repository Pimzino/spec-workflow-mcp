import { useState, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { ExclamationTriangleIcon, EyeIcon, EyeSlashIcon } from '@heroicons/react/24/outline';
import { useAuth } from '../../api/AuthProvider';
import { Field, Input } from '../../ui/Field';
import { IconButton } from '../../ui/IconButton';

export const MIN_PASSWORD_LENGTH = 12;
/** The same as in auth-mode.ts on the server. */
const USERNAME = /^[A-Za-z0-9._-]{2,30}$/;
export const isUsername = (text: string) => USERNAME.test(text);

/** Not through the client: it would wait and try again by itself when there were too many tries. */
export const sendOnce = (path: string, body: object, method = 'POST', signal?: AbortSignal) =>
  fetch(`/api/auth/${path}`, { method, signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);

/** For a new password. When its answer is lost, a proxy sends one of its own, such as 502. That says nothing about the password either. */
export const sendPassword = async (...request: Parameters<typeof sendOnce>) => {
  const res = await sendOnce(...request);
  return res && res.status < 500 ? res : null;
};

export const secondsToWait = (res: Response) => Number(res.headers.get('Retry-After'));

/** What went wrong, for answers that every form can get. A password for Windows is checked by another server, which can have other reasons. */
export function useProblem() {
  const { t, i18n } = useTranslation();
  const { session } = useAuth();
  return (res: Response | null, isWindows = session?.method === 'ad') => {
    if (res?.status === 428) return t('directory.mustChange');
    if (res?.status === 503) return t('directory.down');
    if (res?.status !== 429) return t('login.failed');
    const seconds = secondsToWait(res);
    const [value, unit] = seconds < 60 ? [seconds, 'second'] : [Math.ceil(seconds / 60), 'minute'];
    return t(isWindows ? 'directory.tooMany' : 'login.tooMany', { time: new Intl.NumberFormat(i18n.language, { style: 'unit', unit, unitDisplay: 'long' }).format(value) });
  };
}

export function Problem({ text }: { text?: string }) {
  return (
    text && (
      <p role="alert" className="flex items-start gap-2 text-bad">
        <ExclamationTriangleIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
        {text}
      </p>
    )
  );
}

interface TextProps {
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  error?: string;
}

export function NameField({ value, onChange, error, hint }: TextProps) {
  const { t } = useTranslation();
  return (
    <Field label={t('people.name')} hint={hint} error={error}>
      {(props) => <Input {...props} autoComplete="off" dir="auto" maxLength={100} value={value} onChange={(e) => onChange(e.target.value)} />}
    </Field>
  );
}

export function UsernameField({ label, value, onChange, error, hint, invalid, autoComplete = 'username' }: TextProps & { label?: string; invalid?: boolean; autoComplete?: string }) {
  const { t } = useTranslation();
  return (
    <Field label={label ?? t('login.username')} hint={hint} error={error}>
      {(props) => (
        <Input {...props} aria-invalid={props['aria-invalid'] ?? invalid} name="username" autoComplete={autoComplete} autoCapitalize="none" autoCorrect="off" spellCheck={false} dir="ltr" maxLength={30} value={value} onChange={(e) => onChange(e.target.value)} />
      )}
    </Field>
  );
}

/** Tells a password manager whose password it is, where nobody is asked for it. */
export const HiddenUsername = ({ value = 'admin' }: { value?: string }) => <input type="text" name="username" autoComplete="username" value={value} readOnly hidden />;

/** The password can be looked at, because people type long ones on phones. */
export function PasswordField({ label, hint, error, invalid, isNew, value, onChange, input }: TextProps & { label: string; invalid?: boolean; isNew?: boolean; input?: Ref<HTMLInputElement> }) {
  const { t } = useTranslation();
  const [shown, setShown] = useState(false);
  return (
    <Field label={label} hint={hint} error={error}>
      {(props) => (
        <span className="relative block">
          <Input
            {...props}
            ref={input}
            type={shown ? 'text' : 'password'}
            name={isNew ? 'new-password' : 'password'}
            autoComplete={isNew ? 'new-password' : 'current-password'}
            autoCapitalize="none"
            spellCheck={false}
            dir="ltr"
            required
            aria-invalid={props['aria-invalid'] ?? invalid}
            value={value}
            maxLength={128}
            onChange={(e) => onChange(e.target.value)}
            className="pe-10"
          />
          <span className="absolute inset-y-0 end-0 flex items-center">
            <IconButton label={t(shown ? 'login.hide' : 'login.show')} aria-pressed={shown} onClick={() => setShown(!shown)} className="aria-pressed:bg-transparent">
              {shown ? <EyeSlashIcon /> : <EyeIcon />}
            </IconButton>
          </span>
        </span>
      )}
    </Field>
  );
}
