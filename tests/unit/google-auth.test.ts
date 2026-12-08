import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/lib/firebase', () => ({ firebaseApp: undefined, useFirebaseEmulators: false }));

import { authErrorMessage, observeAccount, signInWithGoogle, signOut } from '../../src/lib/google-auth';

describe('authErrorMessage', () => {
  it('explains a closed popup', () => {
    expect(authErrorMessage({ code: 'auth/popup-closed-by-user' })).toContain('closed before it finished');
  });

  it('explains a blocked popup', () => {
    expect(authErrorMessage({ code: 'auth/popup-blocked' })).toContain('blocked the sign-in window');
  });

  it('explains disabled Google sign-in', () => {
    expect(authErrorMessage({ code: 'auth/operation-not-allowed' })).toContain('not enabled yet');
  });

  it('falls back for any other failure', () => {
    expect(authErrorMessage({ code: 'auth/network-request-failed' })).toContain('could not complete sign-in');
    expect(authErrorMessage('boom')).toContain('could not complete sign-in');
    expect(authErrorMessage(null)).toContain('could not complete sign-in');
  });
});

describe('without Firebase configuration', () => {
  it('reports no account and returns an unsubscribe function', () => {
    const callback = vi.fn();

    const unsubscribe = observeAccount(callback);

    expect(callback).toHaveBeenCalledWith(null);
    expect(unsubscribe()).toBeUndefined();
  });

  it('refuses to start sign-in', async () => {
    await expect(signInWithGoogle()).rejects.toThrow('Learner sign-in is not configured yet.');
  });

  it('signs out harmlessly', async () => {
    await expect(signOut()).resolves.toBeUndefined();
  });
});
