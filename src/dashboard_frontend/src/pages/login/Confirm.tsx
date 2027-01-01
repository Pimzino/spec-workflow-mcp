import { useEffect, useRef, useState } from 'react';
import i18n from 'i18next';
import { useTranslation } from 'react-i18next';
import { ArrowTopRightOnSquareIcon, CheckIcon } from '@heroicons/react/24/outline';
import { useAuth } from '../../api/AuthProvider';
import { Button } from '../../ui/Button';
import { HiddenUsername, PasswordField, Problem } from './fields';

/** Shows that it is really the person who is signed in: their password, or a code from a new sign-in at their company. */
export interface Proof {
  password?: string;
  confirmation?: string;
}

/** What the window of the company login tells the page that opened it. */
export type CompanyAnswer = { confirmation: string } | { problem: string } | { tried: true };
/** It comes from the address, where anybody can write anything. */
export const toProblem = (problem: string) => (i18n.exists(`company.problem.${problem}`) ? `company.problem.${problem}` : 'company.problem.failed');

const CHANNEL = 'swm-company-login';
export const tellPage = (answer: CompanyAnswer) => new BroadcastChannel(CHANNEL).postMessage(answer);

/** Opens the company login in a window of its own, so that nothing on this page is lost. */
export function useCompanyWindow(path: string, onAnswer: (answer: CompanyAnswer) => void): () => void {
  const answered = useRef(onAnswer);
  answered.current = onAnswer;
  // Other tabs hear it too, and have not asked
  const asked = useRef(false);
  useEffect(() => {
    const channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = ({ data }: MessageEvent<CompanyAnswer>) => {
      if (asked.current) answered.current(data);
      asked.current = false;
    };
    return () => channel.close();
  }, []);
  return () => {
    asked.current = true;
    window.open(`/api/auth/sso/${path}`, CHANNEL, 'popup,width=520,height=720');
  };
}

export const isGiven = ({ password, confirmation }: Proof) => Boolean(password || confirmation);

interface ConfirmProps {
  hint: string;
  error?: string;
  proof: Proof;
  onChange: (proof: Proof) => void;
}

function WithCompany({ hint, error, proof, onChange }: ConfirmProps) {
  const { t } = useTranslation();
  const { session } = useAuth();
  const [problem, setProblem] = useState<string>();
  const open = useCompanyWindow('confirm', (answer) => {
    setProblem('problem' in answer ? answer.problem : undefined);
    onChange('confirmation' in answer ? { confirmation: answer.confirmation } : {});
  });
  return (
    <div className="space-y-2">
      <Problem text={error ?? (problem && t(toProblem(problem)))} />
      {proof.confirmation ? (
        <p role="status" className="flex items-start gap-2">
          <CheckIcon className="mt-0.5 size-4 shrink-0 text-ok" aria-hidden />
          {t('company.confirmed')}
        </p>
      ) : (
        <>
          <Button icon={<ArrowTopRightOnSquareIcon className="size-4" />} onClick={open}>
            {t('company.confirm', { name: session!.company })}
          </Button>
          <p className="text-sm text-ink-3">{hint}</p>
        </>
      )}
    </div>
  );
}

/** For changes that an open tab alone must not be able to make. */
export function Confirm(props: ConfirmProps) {
  const { t } = useTranslation();
  const session = useAuth().session!;
  if (session.method === 'sso') return <WithCompany {...props} />;
  const { hint, error, proof, onChange } = props;
  const isWindows = session.method === 'ad';
  return (
    <>
      <HiddenUsername value={session.username.replace(/^ad:/, '')} />
      <PasswordField label={t(isWindows ? 'directory.ownPassword' : 'people.ownPassword')} hint={hint} error={error} value={proof.password ?? ''} onChange={(password) => onChange({ password })} />
    </>
  );
}

/** What to say when somebody could not be confirmed. */
export function useWrongProof(): string {
  const { t } = useTranslation();
  return t(useAuth().session!.method === 'sso' ? 'company.problem.expired' : 'login.wrong');
}
