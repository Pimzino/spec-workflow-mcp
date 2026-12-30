import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { ImplementationLogEntry } from '../../types';
import { CopyButton } from '../../ui/CopyButton';
import { Facts } from '../../ui/Panel';
import { PanelSection } from '../../ui/SidePanel';
import { Badge } from '../../ui/StatusBadge';
import { Time } from '../../ui/Time';

function Path({ value }: { value: string }) {
  return (
    <span className="flex items-center gap-1">
      <bdi dir="ltr" title={value} className="min-w-0 truncate font-mono text-xs">
        {value}
      </bdi>
      <CopyButton text={value} />
    </span>
  );
}

interface Artifact {
  name: ReactNode;
  tag?: string;
  purpose?: string;
  facts: [label: string, value: string | undefined][];
  location?: string;
}

function ArtifactItem({ name, tag, purpose, facts, location }: Artifact) {
  const known = facts.filter((fact): fact is [string, string] => Boolean(fact[1]));
  return (
    <li className="space-y-1 py-2.5 first:pt-0 last:pb-0">
      <p className="flex flex-wrap items-center gap-2 font-medium break-words">
        {name}
        {tag && <Badge>{tag}</Badge>}
      </p>
      {purpose && <p className="break-words text-ink-2">{purpose}</p>}
      {known.length > 0 && (
        <Facts className="text-xs" items={known.map(([label, value]) => ({ label, value: <span className="font-mono break-words">{value}</span> }))} />
      )}
      {location && <Path value={location} />}
    </li>
  );
}

function useArtifacts(artifacts: ImplementationLogEntry['artifacts'] | undefined): { title: string; items: Artifact[] }[] {
  const { t } = useTranslation();
  const scope = (exported: boolean) => t(exported ? 'logs.exported' : 'logs.private');
  const groups = [
    {
      title: t('logs.endpoints'),
      items: artifacts?.apiEndpoints?.map((a) => ({
        name: <code className="font-mono text-xs">{`${a.method} ${a.path}`}</code>,
        purpose: a.purpose,
        facts: [[t('logs.request'), a.requestFormat], [t('logs.response'), a.responseFormat]] as Artifact['facts'],
        location: a.location,
      })),
    },
    {
      title: t('logs.components'),
      items: artifacts?.components?.map((a) => ({
        name: a.name,
        tag: a.type,
        purpose: a.purpose,
        facts: [[t('logs.props'), a.props], [t('logs.exports'), a.exports?.join(', ')]] as Artifact['facts'],
        location: a.location,
      })),
    },
    {
      title: t('logs.functions'),
      items: artifacts?.functions?.map((a) => ({ name: a.name, tag: scope(a.isExported), purpose: a.purpose, facts: [[t('logs.signature'), a.signature]] as Artifact['facts'], location: a.location })),
    },
    {
      title: t('logs.classes'),
      items: artifacts?.classes?.map((a) => ({ name: a.name, tag: scope(a.isExported), purpose: a.purpose, facts: [[t('logs.methods'), a.methods?.join(', ')]] as Artifact['facts'], location: a.location })),
    },
    {
      title: t('logs.integrations'),
      items: artifacts?.integrations?.map((a) => ({
        name: a.description,
        facts: [[t('logs.component'), a.frontendComponent], [t('logs.endpoint'), a.backendEndpoint], [t('logs.dataFlow'), a.dataFlow]] as Artifact['facts'],
      })),
    },
  ];
  return groups.flatMap(({ title, items }) => (items?.length ? [{ title, items }] : []));
}

/** One record in full: what changed, where, and what it added to the code. */
export function LogDetails({ entry, specName, specTitle }: { entry: ImplementationLogEntry; specName: string; specTitle: string }) {
  const { t } = useTranslation();
  const artifacts = useArtifacts(entry.artifacts);
  const { linesAdded, linesRemoved, filesChanged } = entry.statistics;
  const link = 'underline decoration-ink-3 underline-offset-2 hover:decoration-ink';
  const files: [string, string[]][] = [
    [t('logs.created'), entry.filesCreated],
    [t('logs.modified'), entry.filesModified],
  ];
  return (
    <>
      <PanelSection>
        <p className="text-base font-medium break-words">{entry.summary}</p>
      </PanelSection>
      <PanelSection>
        <Facts
          items={[
            { label: t('reviews.columns.spec'), value: <Link to={`/specs/${encodeURIComponent(specName)}`} className={link}>{specTitle}</Link> },
            { label: t('logs.columns.task'), value: <Link to={`/tasks?spec=${encodeURIComponent(specName)}&task=${encodeURIComponent(entry.taskId)}`} className={`tabular ${link}`}>{entry.taskId}</Link> },
            { label: t('activity.columns.time'), value: <Time at={entry.timestamp} absolute className="tabular" /> },
            {
              label: t('activity.columns.lines'),
              value: (
                <span className="tabular">
                  <bdi dir="ltr">
                    <span className="text-ok">+{linesAdded}</span> <span className="text-bad">−{linesRemoved}</span>
                  </bdi>{' '}
                  <span className="text-ink-3">({t('logs.net', { count: linesAdded - linesRemoved })})</span>
                </span>
              ),
            },
            { label: t('logs.columns.files'), value: <span className="tabular">{filesChanged}</span> },
          ]}
        />
      </PanelSection>
      {files.map(
        ([title, list]) =>
          list.length > 0 && (
            <PanelSection key={title} title={`${title} (${list.length})`}>
              <ul className="space-y-0.5">
                {list.map((file) => (
                  <li key={file}>
                    <Path value={file} />
                  </li>
                ))}
              </ul>
            </PanelSection>
          ),
      )}
      {artifacts.map(({ title, items }) => (
        <PanelSection key={title} title={`${title} (${items.length})`}>
          <ul className="divide-y divide-line">
            {items.map((item, i) => (
              <ArtifactItem key={i} {...item} />
            ))}
          </ul>
        </PanelSection>
      ))}
    </>
  );
}
