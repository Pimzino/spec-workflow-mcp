import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AutomationJob } from '../../types';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { Field, Input, Select, Switch } from '../../ui/Field';
import { JOB_TYPES, SCHEDULES, scheduleName, TEMPLATES, type JobInput, type JobType, type ScheduleName } from './jobs';

interface Props {
  /** The job to change, or `new`. Null closes the form. */
  job: AutomationJob | 'new' | null;
  onClose: () => void;
  /** Resolves with the message of the server when it refuses. */
  onSave: (job: JobInput) => Promise<string | undefined>;
}

function Form({ job, onClose, onSave }: Props & { job: AutomationJob | 'new' }) {
  const { t } = useTranslation();
  const old = job === 'new' ? null : job;
  const [type, setType] = useState<JobType>(old?.type ?? 'cleanup-approvals');
  const [name, setName] = useState(old?.name ?? '');
  const [days, setDays] = useState(String(old?.config.daysOld ?? TEMPLATES[type][0]!.daysOld));
  const [schedule, setSchedule] = useState<string>(old?.schedule ?? SCHEDULES[TEMPLATES[type][0]!.schedule]);
  const [custom, setCustom] = useState(old ? scheduleName(old.schedule) === null : false);
  const [enabled, setEnabled] = useState(old?.enabled ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const [checked, setChecked] = useState(false);

  const daysOld = Number(days);
  const badDays = !Number.isInteger(daysOld) || daysOld < 1;
  const useTemplate = (forType: JobType, index: number) => {
    const template = TEMPLATES[forType][index]!;
    setDays(String(template.daysOld));
    setSchedule(SCHEDULES[template.schedule]);
    setCustom(false);
  };
  const template = TEMPLATES[type].findIndex((item) => item.daysOld === daysOld && SCHEDULES[item.schedule] === schedule);
  const save = async () => {
    setChecked(true);
    if (badDays || !schedule.trim()) return;
    setSaving(true);
    const problem = await onSave({ type, name: name.trim() || t(`automation.types.${type}`), enabled, config: { daysOld }, schedule: schedule.trim() });
    setSaving(false);
    if (problem) setError(problem);
    else onClose();
  };

  return (
    <form
      id="job-form"
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <Field label={t('automation.columns.action')} hint={t(`automation.effect.${type}`)}>
        {(props) => (
          <Select
            {...props}
            className="w-full"
            value={type}
            disabled={old !== null}
            onChange={(e) => {
              const next = e.target.value as JobType;
              setType(next);
              useTemplate(next, 0);
            }}
          >
            {JOB_TYPES.map((id) => (
              <option key={id} value={id}>
                {t(`automation.types.${id}`)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {!old && (
        <Field label={t('automation.template')}>
          {(props) => (
            <Select {...props} className="w-full" value={template} onChange={(e) => useTemplate(type, Number(e.target.value))}>
              {template < 0 && <option value={-1}>{t('automation.schedules.custom')}</option>}
              {TEMPLATES[type].map((item, i) => (
                <option key={i} value={i}>
                  {t(`automation.schedules.${item.schedule}`)} · {t('automation.olderThan', { count: item.daysOld })}
                </option>
              ))}
            </Select>
          )}
        </Field>
      )}
      <Field label={t('automation.name')}>
        {(props) => <Input {...props} value={name} maxLength={200} placeholder={t(`automation.types.${type}`)} onChange={(e) => setName(e.target.value)} />}
      </Field>
      <Field label={t(`automation.age.${type}`)} error={checked && badDays ? t('automation.badDays') : undefined}>
        {(props) => <Input {...props} type="number" min={1} step={1} inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} className="tabular w-32" />}
      </Field>
      <Field label={t('automation.columns.schedule')}>
        {(props) => (
          <Select
            {...props}
            className="w-full"
            value={custom ? 'custom' : (scheduleName(schedule) ?? 'custom')}
            onChange={(e) => {
              setCustom(e.target.value === 'custom');
              if (e.target.value !== 'custom') setSchedule(SCHEDULES[e.target.value as ScheduleName]);
            }}
          >
            {[...(Object.keys(SCHEDULES) as ScheduleName[]), 'custom'].map((id) => (
              <option key={id} value={id}>
                {t(`automation.schedules.${id}`)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {custom && (
        <Field label={t('automation.cron')} hint={t('automation.cronHint')}>
          {(props) => <Input {...props} dir="ltr" className="font-mono" value={schedule} spellCheck={false} onChange={(e) => setSchedule(e.target.value)} />}
        </Field>
      )}
      <label className="flex items-center gap-3">
        <Switch checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        {t('automation.enabled')}
      </label>
      {error && (
        <p role="alert" className="text-bad">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          {t('ui.cancel')}
        </Button>
        <Button type="submit" variant="primary" loading={saving}>
          {t('ui.save')}
        </Button>
      </div>
    </form>
  );
}

export function JobForm(props: Props) {
  const { t } = useTranslation();
  return (
    <Dialog open={props.job !== null} onClose={props.onClose} title={t(props.job === 'new' ? 'automation.newTitle' : 'automation.editTitle')}>
      {props.job && <Form {...props} job={props.job} />}
    </Dialog>
  );
}
