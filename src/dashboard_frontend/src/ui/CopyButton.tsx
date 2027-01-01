import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckIcon, ClipboardDocumentIcon } from '@heroicons/react/24/outline';
import { copyText } from '../lib/copy';
import { Button } from './Button';
import { IconButton } from './IconButton';

/** Copies text and says so. With a label it is a button, without one an icon. `what` tells several buttons apart for screen readers. */
export function CopyButton({ text, label, what, className }: { text: string; label?: string; what?: string; className?: string }) {
  const { t } = useTranslation();
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const copy = async () => {
    setState((await copyText(text)) ? 'copied' : 'failed');
    setTimeout(() => setState('idle'), 1800);
  };
  const message = state === 'copied' ? t('ui.copied') : state === 'failed' ? t('ui.copyFailed') : (label ?? t('ui.copy'));
  const icon = state === 'copied' ? <CheckIcon className="size-4 text-ok" /> : <ClipboardDocumentIcon className="size-4" />;
  return (
    <>
      {label ? (
        <Button size="sm" icon={icon} onClick={copy} className={className} aria-label={what && `${message}: ${what}`}>
          {message}
        </Button>
      ) : (
        <IconButton size="sm" label={what ? `${message}: ${what}` : message} onClick={copy} className={className}>
          {icon}
        </IconButton>
      )}
      <span role="status" className="sr-only">
        {state !== 'idle' && message}
      </span>
    </>
  );
}
