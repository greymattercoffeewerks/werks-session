import { firebaseApp, useFirebaseEmulators } from './firebase';

let starting: Promise<void> | undefined;

/**
 * Registers App Check when the build carries a reCAPTCHA site key. The registration is
 * synchronous and the token exchange that follows is not, so this does not guarantee a
 * token on the very first request; once enforcement is on, a request without a token is
 * rejected rather than delayed. Callers may retry after a failed import.
 */
export function startAppCheck(): Promise<void> {
  if (!starting) {
    starting = begin().catch(() => {
      starting = undefined;
    });
  }
  return starting;
}

async function begin(): Promise<void> {
  const siteKey = import.meta.env.VITE_APP_CHECK_SITE_KEY;
  if (!firebaseApp || !siteKey) return;

  // A debug token keeps local runs and the browser suite working when enforcement is on.
  // It is honoured only in a dev build that also has the emulator flag, so a production
  // build cannot activate it even if the variable leaks into a local `.env` file.
  const debugToken = import.meta.env.VITE_APP_CHECK_DEBUG_TOKEN;
  if (import.meta.env.DEV && debugToken && useFirebaseEmulators) {
    (globalThis as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string }).FIREBASE_APPCHECK_DEBUG_TOKEN = debugToken;
  }

  try {
    const { initializeAppCheck, ReCaptchaV3Provider } = await import('firebase/app-check');
    initializeAppCheck(firebaseApp, {
      provider: new ReCaptchaV3Provider(siteKey),
      isTokenAutoRefreshEnabled: true,
    });
  } catch {
    // A wrong or restricted key must not stop the public page. App Check is abuse
    // deterrence; Firestore Rules remain the authority for who may read what.
  }
}
