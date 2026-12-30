import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useApi } from '../../api/ApiProvider';
import type { ProjectTask, SpecTask, TaskStatus } from '../../api/types';
import { CopyButton } from '../../ui/CopyButton';
import { PanelSection } from '../../ui/SidePanel';
import { Skeleton } from '../../ui/states';
import { StatusMenu } from './StatusMenu';

export const promptOf = (task: Pick<SpecTask, 'id' | 'prompt'>, specName: string) =>
  task.prompt ?? `Please work on task ${task.id} for spec "${specName}"`;

function Lines({ items }: { items: string[] }) {
  return (
    <ul className="space-y-1">
      {items.map((item) => (
        <li key={item} className="break-words">
          <bdi>{item}</bdi>
        </li>
      ))}
    </ul>
  );
}

function Files({ files }: { files: string[] }) {
  return (
    <ul className="space-y-0.5">
      {files.map((file) => (
        <li key={file} className="flex items-center gap-1">
          <bdi dir="ltr" className="min-w-0 truncate font-mono text-xs" title={file}>
            {file}
          </bdi>
          <CopyButton text={file} />
        </li>
      ))}
    </ul>
  );
}

/** Everything tasks.md says about one task. */
export function TaskDetails({ task, specTitle, onStatus }: { task: ProjectTask; specTitle: string; onStatus: (status: TaskStatus) => void }) {
  const { t } = useTranslation();
  const { getSpecTasksProgress } = useApi();
  const { specName, id } = task;
  // One answer has the details of every task in the spec, so going from task to task is instant
  const [loaded, setLoaded] = useState<{ specName: string; tasks: SpecTask[] } | null>(null);
  useEffect(() => {
    let live = true;
    getSpecTasksProgress(specName).then(
      ({ taskList }) => live && setLoaded({ specName, tasks: taskList }),
      () => live && setLoaded({ specName, tasks: [] }),
    );
    return () => {
      live = false;
    };
  }, [getSpecTasksProgress, specName]);
  const details = loaded?.specName === specName ? loaded.tasks.find((item) => item.id === id) : undefined;

  const section = (title: string, content: ReactNode) => <PanelSection title={title}>{content}</PanelSection>;
  const seg = encodeURIComponent;
  const link = 'underline decoration-ink-3 underline-offset-2 hover:decoration-ink';
  return (
    <>
      <PanelSection>
        <p className="text-base font-medium break-words"><bdi>{task.description}</bdi></p>
        <div className="mt-2.5 flex min-h-7 flex-wrap items-center gap-3">
          <StatusMenu task={task} onChange={onStatus} />
          {details && <CopyButton label={t('tasks.copyPrompt')} text={promptOf(details, specName)} />}
        </div>
      </PanelSection>
      {task.blockedReason && section(t('tasks.columns.reason'), <p className="break-words"><bdi>{task.blockedReason}</bdi></p>)}
      {section(
        t('reviews.columns.spec'),
        <p className="flex flex-wrap gap-x-4 gap-y-1">
          <Link to={`/specs/${seg(specName)}/tasks`} className={link}>
            {specTitle}
          </Link>
          <Link to={`/logs?spec=${seg(specName)}&task=${seg(id)}`} className={link}>
            {t('tasks.logs')}
          </Link>
        </p>,
      )}
      {loaded?.specName !== specName && (
        <PanelSection>
          <Skeleton />
        </PanelSection>
      )}
      {details?.implementationDetails?.length ? section(t('tasks.implementation'), <Lines items={details.implementationDetails} />) : null}
      {details?.purposes?.length ? section(t('tasks.purpose'), <Lines items={details.purposes} />) : null}
      {details?.files?.length ? section(t('tasks.files'), <Files files={details.files} />) : null}
      {details?.leverage ? section(t('tasks.leverage'), <Files files={details.leverage.split(',').map((file) => file.trim())} />) : null}
      {details?.requirements?.length ? section(t('phase.requirements'), <p className="tabular">{details.requirements.join(', ')}</p>) : null}
      {details?.prompt &&
        section(
          t('tasks.prompt'),
          details.promptStructured?.length ? (
            <dl className="space-y-2">
              {details.promptStructured.map(({ key, value }, i) => (
                <div key={i}>
                  <dt className="text-xs text-ink-3">{key}</dt>
                  <dd className="break-words"><bdi>{value}</bdi></dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="break-words whitespace-pre-wrap"><bdi>{details.prompt}</bdi></p>
          ),
        )}
    </>
  );
}
