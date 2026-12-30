import { useTranslation } from 'react-i18next';
import { Page, PageHeader } from '../../app/Page';
import { useTheme, type Theme } from '../../app/ThemeProvider';
import { LANGUAGES, setLanguage } from '../../i18n';
import { SettingsPage as CleanupJobs } from '../../modules/pages/SettingsPage';
import { useNotifications } from '../../notifications/NotificationProvider';
import { playChime } from '../../notifications/sound';
import { Button } from '../../ui/Button';
import { Select, Switch } from '../../ui/Field';
import { List } from '../../ui/List';
import { SegmentedControl } from '../../ui/Tabs';

const row = 'flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-3';

export default function SettingsPage() {
  const { t, i18n } = useTranslation();
  const { theme, setTheme } = useTheme();
  const { soundOn, setSoundOn, volume, setVolume } = useNotifications();
  const themes: Theme[] = ['system', 'light', 'dark'];

  return (
    <Page>
      <PageHeader title={t('nav.settings')} />
      <List className="mb-10">
        <li className={row}>
          <span className="font-medium">{t('prefs.theme')}</span>
          <SegmentedControl
            label={t('prefs.theme')}
            value={theme}
            onChange={setTheme}
            items={themes.map((id) => ({ id, label: t(`prefs.themes.${id}`) }))}
          />
        </li>
        <li className={row}>
          <label htmlFor="language" className="font-medium">
            {t('prefs.language')}
          </label>
          <Select id="language" value={i18n.language} onChange={(e) => void setLanguage(e.target.value)}>
            {Object.entries(LANGUAGES).map(([code, name]) => (
              <option key={code} value={code} lang={code}>
                {name}
              </option>
            ))}
          </Select>
        </li>
        <li className={row}>
          <label htmlFor="sound" className="font-medium">
            {t('prefs.sound')}
          </label>
          <span className="flex items-center gap-4">
            {soundOn && (
              <>
                <input
                  type="range"
                  min={0.05}
                  max={1}
                  step={0.05}
                  value={volume}
                  aria-label={t('prefs.volume')}
                  onChange={(e) => setVolume(Number(e.target.value))}
                  className="w-28 accent-ink"
                />
                <Button size="sm" onClick={() => void playChime(volume)}>
                  {t('prefs.testSound')}
                </Button>
              </>
            )}
            <Switch id="sound" checked={soundOn} onChange={(e) => setSoundOn(e.target.checked)} />
          </span>
        </li>
      </List>
      <CleanupJobs />
    </Page>
  );
}
