import { useEffect, useRef, type ReactNode } from 'react';
import { NavLink, Navigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useHasLogin, useIsTeam, useMay } from '../../api/AuthProvider';
import { Page, PageHeader } from '../../app/Page';
import { useTheme, type Theme } from '../../app/ThemeProvider';
import { LANGUAGES, setLanguage } from '../../i18n';
import { cn } from '../../lib/cn';
import { useStoredState } from '../../lib/useStoredState';
import { useNotifications } from '../../notifications/NotificationProvider';
import { playChime } from '../../notifications/sound';
import { Button } from '../../ui/Button';
import { Select, Switch } from '../../ui/Field';
import { frame } from '../../ui/Panel';
import { SegmentedControl } from '../../ui/Tabs';
import { About } from './About';
import { Login } from './Login';
import { People } from './People';
import { Tokens } from './Tokens';


function Row({ label, hint, htmlFor, children }: { label: string; hint?: string; htmlFor?: string; children: ReactNode }) {
  const Label = htmlFor ? 'label' : 'span';
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-line px-4 py-3 last:border-b-0">
      <div>
        <Label htmlFor={htmlFor} className="font-medium">
          {label}
        </Label>
        {hint && <p className="text-ink-3">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

function General() {
  const { t, i18n } = useTranslation();
  return (
    <Row label={t('prefs.language')} htmlFor="language">
      <Select id="language" value={i18n.language} onChange={(e) => void setLanguage(e.target.value)}>
        {Object.entries(LANGUAGES).map(([code, name]) => (
          <option key={code} value={code} lang={code}>
            {name}
          </option>
        ))}
      </Select>
    </Row>
  );
}

function Notifications() {
  const { t } = useTranslation();
  const { soundOn, setSoundOn, volume, setVolume } = useNotifications();
  return (
    <>
      <Row label={t('prefs.sound')} hint={t('prefs.soundHint')} htmlFor="sound">
        <Switch id="sound" checked={soundOn} onChange={(e) => setSoundOn(e.target.checked)} />
      </Row>
      <Row label={t('prefs.volume')} htmlFor="volume">
        <span className="flex items-center gap-3">
          <input id="volume" type="range" min={0.05} max={1} step={0.05} disabled={!soundOn} value={volume} onChange={(e) => setVolume(Number(e.target.value))} className="w-36 accent-ink disabled:opacity-45" />
          <Button disabled={!soundOn} onClick={() => void playChime(volume)}>
            {t('prefs.testSound')}
          </Button>
        </span>
      </Row>
    </>
  );
}

function Appearance() {
  const { t } = useTranslation();
  const { theme, setTheme } = useTheme();
  const [compact, setCompact] = useStoredState('swm:compact', false);
  const themes: Theme[] = ['system', 'light', 'dark'];
  return (
    <>
      <Row label={t('prefs.theme')}>
        <SegmentedControl label={t('prefs.theme')} value={theme} onChange={setTheme} items={themes.map((id) => ({ id, label: t(`prefs.themes.${id}`) }))} />
      </Row>
      <Row label={t('table.compact')} hint={t('prefs.compactHint')} htmlFor="compact">
        <Switch id="compact" checked={compact} onChange={(e) => setCompact(e.target.checked)} />
      </Row>
    </>
  );
}

/** Rows in one frame. The other sections bring their own. */
const ROWS = { general: General, notifications: Notifications, appearance: Appearance };
const PAGES = { login: Login, people: People, tokens: Tokens, about: About };
type SectionId = keyof typeof ROWS | keyof typeof PAGES;

export default function SettingsPage() {
  const { t } = useTranslation();
  const { section = 'general' } = useParams();
  const isAdmin = useMay('admin');
  const isTeam = useIsTeam();
  const hasLogin = useHasLogin();
  const hasTokens = useMay('reviewer') && hasLogin;
  const sections: SectionId[] = ['general', 'notifications', 'appearance', ...(isAdmin ? (['login'] as const) : []), ...(isAdmin && isTeam ? (['people'] as const) : []), ...(hasTokens ? (['tokens'] as const) : []), 'about'];
  const active = sections.find((id) => id === section);
  const tab = useRef<HTMLUListElement>(null);
  // On a phone, the sections are one row that scrolls
  useEffect(() => {
    void tab.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active]);
  if (!active) return <Navigate to="/settings" replace />;
  const Content = active in PAGES ? PAGES[active as keyof typeof PAGES] : null;
  const Rows = active in ROWS ? ROWS[active as keyof typeof ROWS] : null;
  return (
    <Page>
      <PageHeader title={t('nav.settings')} />
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-x-8 gap-y-4 md:grid-cols-[11rem_minmax(0,48rem)]">
        <nav aria-label={t('prefs.sections')}>
          <ul ref={tab} className="flex gap-1 overflow-x-auto md:block md:space-y-px">
            {sections.map((id) => (
              <li key={id}>
                <NavLink
                  to={id === 'general' ? '/settings' : `/settings/${id}`}
                  end
                  aria-current={id === active ? 'page' : undefined}
                  className={cn('touch flex h-8 items-center rounded-control px-2.5 whitespace-nowrap text-ink-2 hover:bg-hover hover:text-ink', id === active && 'bg-hover font-medium text-ink')}
                >
                  {t(`prefs.section.${id}`)}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <section aria-label={t(`prefs.section.${active}`)} className="min-w-0">
          {Rows && (
            <div className={frame}>
              <Rows />
            </div>
          )}
          {Content && <Content />}
        </section>
      </div>
    </Page>
  );
}
