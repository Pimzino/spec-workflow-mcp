import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { Confirm, isGiven, type Proof, useWrongProof } from '../login/Confirm';
import { Problem, useProblem } from '../login/fields';

/** A change that needs a second look, or to know that it is really this admin. */
export interface Question {
  title: string;
  body: string;
  action: string;
  danger?: boolean;
  asksProof?: boolean;
  onDone?: () => void;
  send: (proof: Proof) => Promise<Response | null>;
}

/** Asks before a change. Keeps what it asked while the dialog closes. */
export function Ask({ question, onClose, onDone }: { question: Question | null; onClose: () => void; onDone: (res: Response, question: Question) => Promise<void> }) {
  const { t } = useTranslation();
  const problem = useProblem();
  const wrongProof = useWrongProof();
  const [proof, setProof] = useState<Proof>({});
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setProof({});
    setError(undefined);
  }, [question]);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await question!.send(proof);
    setBusy(false);
    if (res?.ok) return onDone(res, question!);
    setError(res?.status === 401 ? wrongProof : res?.status === 409 ? t('people.lastAdmin') : problem(res));
    if (proof.confirmation) setProof({});
  };
  return (
    <Dialog open={question !== null} onClose={onClose} title={question?.title ?? ''} description={question?.body}>
      <form noValidate onSubmit={(e) => void send(e)} className="space-y-4">
        {question?.asksProof ? <Confirm hint={t('people.ownPasswordHint')} error={error} proof={proof} onChange={setProof} /> : <Problem text={error} />}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t('ui.cancel')}
          </Button>
          <Button type="submit" variant={question?.danger ? 'danger' : 'primary'} loading={busy} disabled={question?.asksProof && !isGiven(proof)}>
            {question?.action}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
