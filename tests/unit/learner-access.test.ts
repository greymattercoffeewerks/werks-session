import { afterEach, describe, expect, it, vi } from 'vitest';

const firestoreMock = vi.hoisted(() => ({
  collection: vi.fn((_db: unknown, name: string) => ({ name })),
  doc: vi.fn((...segments: unknown[]) => ({ path: segments.slice(1).join('/') })),
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  query: vi.fn((collection: unknown, ...constraints: unknown[]) => ({ collection, constraints })),
  where: vi.fn((field: string, operation: string, value: unknown) => ({ field, operation, value })),
}));

vi.mock('firebase/firestore', () => firestoreMock);
vi.mock('../../src/lib/firebase', () => ({ firestore: { name: 'test-firestore' } }));

import { loadLearnerAccess } from '../../src/lib/learner-access';

afterEach(() => vi.clearAllMocks());

const doc = (data: Record<string, unknown>) => ({ exists: () => true, data: () => data });

describe('loadLearnerAccess', () => {
  it('is pending when there is no grant', async () => {
    firestoreMock.getDoc.mockResolvedValueOnce({ exists: () => false, data: () => ({}) });

    await expect(loadLearnerAccess('learner-uid')).resolves.toEqual({ state: 'pending' });
    expect(firestoreMock.getDocs).not.toHaveBeenCalled();
  });

  it('is pending for a suspended grant', async () => {
    firestoreMock.getDoc.mockResolvedValueOnce(doc({ status: 'suspended', personId: 'person-1' }));

    await expect(loadLearnerAccess('learner-uid')).resolves.toEqual({ state: 'pending' });
  });

  it('is pending when the grant has no person id', async () => {
    firestoreMock.getDoc.mockResolvedValueOnce(doc({ status: 'active', personId: '  ' }));

    await expect(loadLearnerAccess('learner-uid')).resolves.toEqual({ state: 'pending' });
  });

  it('returns the confirmed sessions and drops incomplete enrolments', async () => {
    firestoreMock.getDoc
      .mockResolvedValueOnce(doc({ status: 'active', personId: 'person-1' }))
      .mockResolvedValueOnce({ exists: () => false, data: () => ({}) })
      .mockResolvedValueOnce({
        id: 'brew101-01',
        exists: () => true,
        data: () => ({ title: 'Manual Brew Foundations', offeringId: 'brew101' }),
      })
      .mockResolvedValueOnce({
        id: 'cupping-01',
        exists: () => true,
        data: () => ({ title: '', offeringId: 'cupping' }),
      });
    firestoreMock.getDocs.mockResolvedValueOnce({
      docs: [
        { data: () => ({ sessionId: '' }) },
        { data: () => ({ sessionId: 'missing-session' }) },
        { data: () => ({ sessionId: 'brew101-01' }) },
        { data: () => ({ sessionId: 'cupping-01' }) },
      ],
    });

    const access = await loadLearnerAccess('learner-uid');

    expect(access).toEqual({
      state: 'confirmed',
      sessions: [
        { id: 'brew101-01', title: 'Manual Brew Foundations', offeringId: 'brew101' },
        { id: 'cupping-01', title: 'Confirmed session', offeringId: 'cupping' },
      ],
    });
    expect(firestoreMock.where).toHaveBeenCalledWith('uid', '==', 'learner-uid');
    expect(firestoreMock.where).toHaveBeenCalledWith('personId', '==', 'person-1');
    expect(firestoreMock.where).toHaveBeenCalledWith('status', '==', 'confirmed');
  });

  it('returns an empty confirmed list when every enrolment is incomplete', async () => {
    firestoreMock.getDoc
      .mockResolvedValueOnce(doc({ status: 'active', personId: 'person-1' }))
      .mockResolvedValueOnce({ exists: () => false, data: () => ({}) });
    firestoreMock.getDocs.mockResolvedValueOnce({
      docs: [{ data: () => ({ sessionId: 'missing-session' }) }],
    });

    await expect(loadLearnerAccess('learner-uid')).resolves.toEqual({ state: 'confirmed', sessions: [] });
  });
});
