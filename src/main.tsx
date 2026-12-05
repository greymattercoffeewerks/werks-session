import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { startAppCheck } from './lib/app-check';
import './fonts.css';
import './styles.css';

async function boot() {
  // Inert without VITE_APP_CHECK_SITE_KEY. Never let App Check stop the page from
  // rendering; it is abuse deterrence, and Rules decide access.
  try {
    await startAppCheck();
  } catch {
    // startAppCheck already swallows its own failures; this is a second guard.
  }
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void boot();
