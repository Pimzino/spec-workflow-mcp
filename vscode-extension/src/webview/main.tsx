import i18next from 'i18next';
import { createRoot } from 'react-dom/client';
import { initReactI18next } from 'react-i18next';
import '@vscode/codicons/dist/codicon.css';
import './style.css';
import type { ToWebview } from '../shared/protocol';
import { App } from './App';
import { setLatestState, setTab } from './store';
import { send } from './vscode';

const container = document.getElementById('root')!;
const root = createRoot(container);

/** The extension sends the texts, so this page holds only one language and English. */
async function useLanguage({ language, texts, shared, english, sharedEnglish }: Extract<ToWebview, { type: 'language' }>) {
  await i18next.use(initReactI18next).init({
    lng: language,
    fallbackLng: 'en',
    ns: ['extension', 'dashboard'],
    defaultNS: 'extension',
    fallbackNS: 'dashboard',
    interpolation: { escapeValue: false },
    resources: { en: { extension: english, dashboard: sharedEnglish }, [language]: { extension: texts, dashboard: shared } },
  });
  document.documentElement.lang = language;
  document.documentElement.dir = i18next.dir(language);
  root.render(<App key={language} />);
}

function play(sound: string, volume: number) {
  const audio = new Audio(`${container.dataset.sounds}/${sound}.wav`);
  audio.volume = volume;
  // Refused until somebody has clicked in this view
  audio.play().catch(() => undefined);
}

window.addEventListener('message', ({ data }: MessageEvent<ToWebview>) => {
  if (data.type === 'language') void useLanguage(data);
  else if (data.type === 'state') setLatestState(data.state);
  else if (data.type === 'show') setTab(data.tab);
  else if (data.type === 'play') play(data.sound, data.volume);
});

send({ type: 'ready' });
