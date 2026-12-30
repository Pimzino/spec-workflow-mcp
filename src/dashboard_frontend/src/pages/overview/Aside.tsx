import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useApi } from '../../api/ApiProvider';
import { useProjects } from '../../api/ProjectProvider';
import { isNewer } from '../../lib/version';
import { CopyButton } from '../../ui/CopyButton';
import { Facts, frame, Panel } from '../../ui/Panel';
import { ProjectStateText } from '../../ui/ProjectStateText';
import { Skeleton } from '../../ui/states';
import { StatusDot } from '../../ui/StatusBadge';
import { Time } from '../../ui/Time';
import { useActivity, useDescribe } from '../activity/useActivity';

export function RecentActivity({ shown }: { shown: number }) {
  const { t } = useTranslation();
  const { data } = useActivity(shown);
  const describe = useDescribe();
  return (
    <Panel title={t('overview.activity')} link={data && data.total > shown ? { to: '/activity', label: t('overview.viewAll', { count: data.total }) } : undefined}>
      <ul className={`${frame} divide-y divide-line`}>
        {!data && <li className="p-4"><Skeleton /></li>}
        {data?.total === 0 && <li className="px-4 py-3 text-ink-3">{t('activity.none')}</li>}
        {data?.events.map((event) => {
          const { key, status, title, subject, href } = describe(event);
          return (
            <li key={key}>
              <Link to={href} className="block px-3 py-1.5 leading-4.5 hover:bg-hover focus-visible:-outline-offset-2">
                <span className="flex items-center gap-2">
                  <StatusDot status={status} />
                  <span className="flex-1 truncate">{title}</span>
                  <Time at={event.at} className="tabular text-xs text-ink-3" />
                </span>
                <span className="block truncate ps-[0.9375rem] text-xs text-ink-3" title={subject}>
                  {subject}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

export function Environment() {
  const { t } = useTranslation();
  const { info } = useApi();
  const { currentProject } = useProjects();
  if (!currentProject) return null;
  const { projectPath } = currentProject;
  return (
    <Panel title={t('overview.environment')}>
      <div className={`${frame} px-4 py-3`}>
        <Facts
          items={[
            {
              label: t('overview.agents'),
              value: <ProjectStateText project={currentProject} />,
            },
            {
              label: t('overview.path'),
              value: (
                <span className="flex items-center gap-1">
                  <bdi dir="ltr" title={projectPath} className="truncate font-mono text-xs">
                    {projectPath}
                  </bdi>
                  <CopyButton text={projectPath} className="-my-1" />
                </span>
              ),
            },
            {
              label: t('version.label'),
              value: (
                <span className="tabular">
                  {info?.version ?? '—'}
                  {isNewer(info?.latestVersion, info?.version) && <span className="ms-2 text-ink-3">{t('version.update', { version: info?.latestVersion })}</span>}
                </span>
              ),
            },
          ]}
        />
      </div>
    </Panel>
  );
}
