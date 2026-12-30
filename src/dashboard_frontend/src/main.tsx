import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './app/App';
import { initI18n } from './i18n';
import { currentUrl } from './lib/legacyUrl';
import './styles/index.css';

const moved = currentUrl(location.pathname, location.search, location.hash);
if (moved) history.replaceState(null, '', moved);

void initI18n().then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      {/* Inputs are bound to the URL. A transition would let them lag behind the typing. */}
      <BrowserRouter useTransitions={false}>
        <App />
      </BrowserRouter>
    </StrictMode>,
  );
});
