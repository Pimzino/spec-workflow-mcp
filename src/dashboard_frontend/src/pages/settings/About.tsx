import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowTopRightOnSquareIcon } from '@heroicons/react/24/outline';
import { useApi } from '../../api/ApiProvider';
import { DOCS_URL, GITHUB_URL, ISSUES_URL, NPM_URL, SUPPORT_URL } from '../../lib/links';
import { isNewer } from '../../lib/version';
import { Markdown } from '../../markdown/Markdown';
import { Facts, frame, Panel } from '../../ui/Panel';
import { Command, Skeleton } from '../../ui/states';
import { START_AT_LOGIN, useStartAtLogin } from '../connect/useStartAtLogin';

/** The version that runs, what is new in it, and where the project lives. */
export function About() {
  const { t } = useTranslation();
  const { info, getChangelog } = useApi();
  const version = info?.version;
  const startAtLogin = useStartAtLogin();
  const [notes, setNotes] = useState<string | null>();
  useEffect(() => {
    if (!version) return;
    let live = true;
    getChangelog(version).then(({ content }) => live && setNotes(content), () => live && setNotes(null));
    return () => {
      live = false;
    };
  }, [getChangelog, version]);
  const update = isNewer(info?.latestVersion, version);
  const links = [
    { href: DOCS_URL, label: t('nav.docs') },
    { href: GITHUB_URL, label: 'GitHub' },
    { href: NPM_URL, label: 'npm' },
    { href: ISSUES_URL, label: t('about.report') },
    { href: SUPPORT_URL, label: t('support.project') },
  ];
  return (
    <div className="space-y-5">
      <div className={frame}>
        <div className="space-y-3 px-4 py-3">
          <Facts
            className="tabular"
            items={[
              { label: t('version.label'), value: version ?? '—' },
              { label: t('about.latest'), value: info?.latestVersion ? `${info.latestVersion}${update ? '' : ` · ${t('version.current')}`}` : t('about.unknown') },
            ]}
          />
          {update && (
            <div>
              <p className="mb-2">{t('about.updateHint')}</p>
              <Command text={startAtLogin?.on ? `${START_AT_LOGIN} on` : 'npx -y @pimzino/spec-workflow-mcp@latest'} />
            </div>
          )}
        </div>
        <ul className="grid border-t border-line sm:grid-cols-2">
          {links.map(({ href, label }) => (
            <li key={href}>
              <a href={href} target="_blank" rel="noopener noreferrer" className="touch flex items-center gap-2 px-4 py-2 hover:bg-hover focus-visible:-outline-offset-2">
                {label}
                <ArrowTopRightOnSquareIcon className="size-3.5 text-ink-3" aria-hidden />
              </a>
            </li>
          ))}
        </ul>
      </div>
      <Panel title={t('about.changelog')}>
        <div className={`${frame} px-5 py-5`}>
          {notes === undefined && <Skeleton />}
          {notes === null && <p className="text-ink-3">{t('about.noNotes')}</p>}
          {notes && (
            <div dir="auto" className="doc doc-small">
              <Markdown source={notes} />
            </div>
          )}
        </div>
      </Panel>
    </div>
  );
}
