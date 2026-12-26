import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import LotPage from './components/LotPage.jsx';
import EvidencePage from './components/EvidencePage.jsx';
// Fonts are bundled by Vite (no CDN), so the dashboard still renders offline on stage (D30, D36).
import '@fontsource/ibm-plex-sans/latin-400.css';
import '@fontsource/ibm-plex-sans/latin-500.css';
import '@fontsource/ibm-plex-sans/latin-600.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import './styles.css';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {/* /lot/<code> is what a lot's QR label points to (D39); /evidence/<code> is a lot's audit evidence
        summary for a buyer (D49); everything else is the dashboard. */}
    {/^\/lot(\/|$)/.test(window.location.pathname) ? <LotPage />
      : /^\/evidence(\/|$)/.test(window.location.pathname) ? <EvidencePage /> : <App />}
  </StrictMode>
);
