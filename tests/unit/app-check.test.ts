import { afterEach, describe, expect, it, vi } from 'vitest';

const initializeAppCheck = vi.hoisted(() => vi.fn());
const firebaseMock = vi.hoisted(() => ({
  app: { name: 'test-app' } as unknown,
  emulators: false,
}));

vi.mock('firebase/app-check', () => ({
  initializeAppCheck,
  ReCaptchaV3Provider: class {
    constructor(readonly siteKey: string) {}
  },
}));

vi.mock('../../src/lib/firebase', () => ({
  get firebaseApp() {
    return firebaseMock.app;
  },
  get useFirebaseEmulators() {
    return firebaseMock.emulators;
  },
}));

async function boot() {
  vi.resetModules();
  const module = await import('../../src/lib/app-check');
  await module.startAppCheck();
}

afterEach(() => {
  vi.unstubAllEnvs();
  initializeAppCheck.mockReset();
  firebaseMock.emulators = false;
  delete (globalThis as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string }).FIREBASE_APPCHECK_DEBUG_TOKEN;
});

describe('startAppCheck', () => {
  it('does nothing when no site key is configured', async () => {
    vi.stubEnv('VITE_APP_CHECK_SITE_KEY', '');

    await boot();

    expect(initializeAppCheck).not.toHaveBeenCalled();
  });

  it('attaches tokens with the configured site key', async () => {
    vi.stubEnv('VITE_APP_CHECK_SITE_KEY', 'site-key-123');

    await boot();

    expect(initializeAppCheck).toHaveBeenCalledTimes(1);
    const [app, options] = initializeAppCheck.mock.calls[0] as [unknown, { provider: { siteKey: string } }];
    expect(app).toEqual({ name: 'test-app' });
    expect(options.provider.siteKey).toBe('site-key-123');
  });

  it('keeps booting when App Check refuses the key', async () => {
    vi.stubEnv('VITE_APP_CHECK_SITE_KEY', 'bad-key');
    initializeAppCheck.mockImplementation(() => {
      throw new Error('appCheck/argument-error');
    });

    await expect(boot()).resolves.toBeUndefined();
  });

  it('shares one attempt between concurrent callers', async () => {
    vi.stubEnv('VITE_APP_CHECK_SITE_KEY', 'site-key-123');
    vi.resetModules();
    const module = await import('../../src/lib/app-check');

    await Promise.all([module.startAppCheck(), module.startAppCheck()]);

    expect(initializeAppCheck).toHaveBeenCalledTimes(1);
  });

  it('honours a debug token with the emulator flag in a dev build', async () => {
    vi.stubEnv('VITE_APP_CHECK_SITE_KEY', 'site-key-123');
    vi.stubEnv('VITE_APP_CHECK_DEBUG_TOKEN', 'debug-token');
    firebaseMock.emulators = true;

    await boot();

    expect((globalThis as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string }).FIREBASE_APPCHECK_DEBUG_TOKEN).toBe(
      'debug-token',
    );
  });

  it('leaves the debug token alone in a production build', async () => {
    vi.stubEnv('VITE_APP_CHECK_SITE_KEY', 'site-key-123');
    vi.stubEnv('VITE_APP_CHECK_DEBUG_TOKEN', 'debug-token');
    vi.stubEnv('DEV', false);
    firebaseMock.emulators = true;

    await boot();

    expect((globalThis as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string }).FIREBASE_APPCHECK_DEBUG_TOKEN).toBeUndefined();
  });
});
