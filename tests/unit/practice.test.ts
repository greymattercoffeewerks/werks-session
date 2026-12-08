import { afterEach, describe, expect, it, vi } from 'vitest';

const firestoreMock = vi.hoisted(() => ({
  collection: vi.fn((parent: { path: string }, name: string) => ({ path: `${parent.path}/${name}` })),
  doc: vi.fn((...segments: unknown[]) => {
    const [first, ...rest] = segments;
    if (first && typeof first === 'object' && 'path' in first) {
      return { path: `${(first as { path: string }).path}/${rest.join('/')}` };
    }
    return { path: rest.join('/') };
  }),
  getDoc: vi.fn(),
  serverTimestamp: vi.fn(() => ({ sentinel: 'server-timestamp' })),
  updateDoc: vi.fn(() => Promise.resolve()),
  writeBatch: vi.fn(),
}));

vi.mock('firebase/firestore', () => firestoreMock);
vi.mock('../../src/lib/firebase', () => ({ firestore: { name: 'test-firestore' } }));

import {
  emptyPracticeWeeks,
  loadPracticeChallenge,
  practiceWeek,
  savePracticeWeek,
  startPracticeChallenge,
  submitPracticeWeek,
} from '../../src/lib/practice';

afterEach(() => vi.clearAllMocks());

const weekDoc = (data: Record<string, unknown>) => ({
  exists: () => true,
  data: () => data,
});

const grant = (data: Record<string, unknown>) => ({
  exists: () => true,
  data: () => data,
});

const submitted = {
  focus: 'Ratio',
  coffee: 'Konga',
  recipe: '15 g : 250 g',
  tastingNote: 'Sweet',
  changeMade: 'Grind finer',
  complete: true,
  status: 'submitted',
};

describe('practiceWeek', () => {
  it('keeps known fields and drops blank or unknown ones', () => {
    expect(
      practiceWeek({
        focus: 'Ratio',
        coffee: '   ',
        tastingNote: 'Sweet',
        complete: true,
        status: 'returned',
        reviewerNote: 'Compare once more',
        reviewedAt: { seconds: 1 },
        extra: 'ignored',
      }),
    ).toEqual({
      focus: 'Ratio',
      coffee: '',
      recipe: '',
      tastingNote: 'Sweet',
      changeMade: '',
      complete: true,
      status: 'returned',
      reviewerNote: 'Compare once more',
      reviewedAt: { seconds: 1 },
    });
    expect(practiceWeek(null).status).toBe('draft');
    expect(practiceWeek({ status: 'approved' }).status).toBe('approved');
  });
});

describe('loadPracticeChallenge', () => {
  it('returns null before the learner starts', async () => {
    firestoreMock.getDoc.mockResolvedValueOnce({ exists: () => false, data: () => ({}) });

    await expect(loadPracticeChallenge('brew101-01', 'learner-uid')).resolves.toBeNull();
  });

  it('builds four weeks and reports the strongest status', async () => {
    firestoreMock.getDoc
      .mockResolvedValueOnce(grant({ status: 'active' }))
      .mockResolvedValueOnce(weekDoc({ ...submitted, weekId: 'week1' }))
      .mockResolvedValueOnce(weekDoc({ status: 'returned', focus: 'Grind' }))
      .mockResolvedValueOnce(weekDoc({ status: 'draft' }))
      .mockResolvedValueOnce({ exists: () => false, data: () => ({}) });

    const challenge = await loadPracticeChallenge('brew101-01', 'learner-uid');

    expect(challenge?.status).toBe('submitted');
    expect(challenge?.weeks.week1).toMatchObject({ focus: 'Ratio', status: 'submitted' });
    expect(challenge?.weeks.week2).toMatchObject({ focus: 'Grind', status: 'returned' });
    expect(challenge?.weeks.week4.status).toBe('draft');
  });

  it('reports a returned week when nothing is submitted', async () => {
    firestoreMock.getDoc
      .mockResolvedValueOnce(grant({ status: 'active' }))
      .mockResolvedValueOnce(weekDoc({ status: 'returned' }))
      .mockResolvedValueOnce(weekDoc({ status: 'draft' }))
      .mockResolvedValueOnce(weekDoc({ status: 'draft' }))
      .mockResolvedValueOnce(weekDoc({ status: 'draft' }));

    const challenge = await loadPracticeChallenge('brew101-01', 'learner-uid');

    expect(challenge?.status).toBe('returned');
  });
});

describe('startPracticeChallenge', () => {
  it('refuses a learner without an active grant', async () => {
    firestoreMock.getDoc.mockResolvedValueOnce(grant({ status: 'suspended', personId: 'person-1' }));

    await expect(startPracticeChallenge('brew101-01', 'learner-uid')).rejects.toThrow('Learner access is not active.');
    expect(firestoreMock.writeBatch).not.toHaveBeenCalled();
  });

  it('refuses a grant without a person id', async () => {
    firestoreMock.getDoc.mockResolvedValueOnce(grant({ status: 'active' }));

    await expect(startPracticeChallenge('brew101-01', 'learner-uid')).rejects.toThrow('Learner access is not active.');
  });

  it('writes the header and four week documents in one batch', async () => {
    const batch = { set: vi.fn(), commit: vi.fn(() => Promise.resolve()) };
    firestoreMock.writeBatch.mockReturnValue(batch);
    firestoreMock.getDoc.mockResolvedValueOnce(grant({ status: 'active', personId: 'person-1' }));

    const challenge = await startPracticeChallenge('brew101-01', 'learner-uid');

    expect(batch.set).toHaveBeenCalledTimes(5);
    const header = batch.set.mock.calls[0] as unknown as [{ path: string }, Record<string, unknown>];
    expect(header[0].path).toBe('sessions/brew101-01/challenges/learner-uid');
    expect(header[1]).toMatchObject({
      sessionId: 'brew101-01',
      ownerUid: 'learner-uid',
      personId: 'person-1',
      createdAt: { sentinel: 'server-timestamp' },
    });
    const weekCalls = batch.set.mock.calls.slice(1) as unknown as [{ path: string }, Record<string, unknown>][];
    expect(weekCalls.map(([ref]) => ref.path)).toEqual([
      'sessions/brew101-01/challenges/learner-uid/weeks/week1',
      'sessions/brew101-01/challenges/learner-uid/weeks/week2',
      'sessions/brew101-01/challenges/learner-uid/weeks/week3',
      'sessions/brew101-01/challenges/learner-uid/weeks/week4',
    ]);
    weekCalls.forEach(([, data]) => expect(data).toMatchObject({ status: 'draft', complete: false }));
    expect(batch.commit).toHaveBeenCalledTimes(1);
    expect(challenge.weeks).toEqual(emptyPracticeWeeks());
  });
});

describe('week writes', () => {
  it('saves one week as a draft without touching the others', async () => {
    const week = practiceWeek({ ...submitted, status: 'returned' });

    await savePracticeWeek('brew101-01', 'learner-uid', 'week2', week);

    expect(firestoreMock.updateDoc).toHaveBeenCalledTimes(1);
    const [ref, payload] = firestoreMock.updateDoc.mock.calls[0] as unknown as [
      { path: string },
      Record<string, unknown>,
    ];
    expect(ref.path).toBe('sessions/brew101-01/challenges/learner-uid/weeks/week2');
    expect(payload).toMatchObject({
      focus: 'Ratio',
      status: 'draft',
      complete: true,
      updatedAt: { sentinel: 'server-timestamp' },
    });
  });

  it('submits one week with a server timestamp', async () => {
    const week = practiceWeek(submitted);

    await submitPracticeWeek('brew101-01', 'learner-uid', 'week1', week);

    const [ref, payload] = firestoreMock.updateDoc.mock.calls[0] as unknown as [
      { path: string },
      Record<string, unknown>,
    ];
    expect(ref.path).toBe('sessions/brew101-01/challenges/learner-uid/weeks/week1');
    expect(payload).toMatchObject({
      status: 'submitted',
      submittedAt: { sentinel: 'server-timestamp' },
      updatedAt: { sentinel: 'server-timestamp' },
    });
  });
});
