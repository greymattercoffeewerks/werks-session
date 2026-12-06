import { afterEach, describe, expect, it, vi } from 'vitest';

const firestoreMock = vi.hoisted(() => ({
  collection: vi.fn((_db: unknown, name: string) => ({ kind: 'collection', name })),
  collectionGroup: vi.fn((_db: unknown, name: string) => ({ kind: 'collectionGroup', name })),
  doc: vi.fn((...segments: unknown[]) => ({ path: segments.slice(1).join('/') })),
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  limit: vi.fn((n: number) => ({ kind: 'limit', n })),
  orderBy: vi.fn((field: string, direction: string) => ({ kind: 'orderBy', field, direction })),
  query: vi.fn((collection: unknown, ...constraints: unknown[]) => ({ collection, constraints })),
  serverTimestamp: vi.fn(() => ({ sentinel: 'server-timestamp' })),
  startAfter: vi.fn((cursor: unknown) => ({ kind: 'startAfter', cursor })),
  updateDoc: vi.fn(() => Promise.resolve()),
  where: vi.fn((field: string, operation: string, value: unknown) => ({
    kind: 'where',
    field,
    operation,
    value,
  })),
}));

vi.mock('firebase/firestore', () => firestoreMock);
vi.mock('../../src/lib/firebase', () => ({ firestore: { name: 'test-firestore' } }));

import { loadInstructorAccess, loadMoreReviews, reviewPracticeWeek } from '../../src/lib/instructor-access';

afterEach(() => vi.clearAllMocks());

const weekDocument = (data: Record<string, unknown>) => ({ data: () => data });

describe('reviewPracticeWeek', () => {
  it('stamps the review with the server timestamp the Rules require, on the week document', async () => {
    await reviewPracticeWeek('brew101-01', 'learner-uid', 'week2', 'returned', '  Compare the sweetness once more.  ');

    expect(firestoreMock.updateDoc).toHaveBeenCalledTimes(1);
    const [ref, payload] = firestoreMock.updateDoc.mock.calls[0] as unknown as [
      { path: string },
      Record<string, unknown>,
    ];
    expect(ref.path).toBe('sessions/brew101-01/challenges/learner-uid/weeks/week2');
    expect(payload).toMatchObject({
      status: 'returned',
      reviewerNote: 'Compare the sweetness once more.',
      reviewedAt: { sentinel: 'server-timestamp' },
      updatedAt: { sentinel: 'server-timestamp' },
    });
  });

  it('refuses to review without feedback', async () => {
    await expect(reviewPracticeWeek('brew101-01', 'learner-uid', 'week1', 'approved', '   ')).rejects.toThrow(
      'Feedback is required',
    );
    expect(firestoreMock.updateDoc).not.toHaveBeenCalled();
  });
});

describe('loadInstructorAccess', () => {
  it('pages the queue and history from the weeks collection group, not from the learner documents', async () => {
    firestoreMock.getDoc.mockImplementation((ref: { path: string }) => {
      if (ref.path.startsWith('access_grants/')) {
        return Promise.resolve({
          exists: () => true,
          data: () => ({ status: 'active', role: 'instructor', personId: 'person-1' }),
        });
      }
      return Promise.resolve({ exists: () => true, data: () => ({ title: 'Brew 101', offeringId: 'brew101' }) });
    });

    firestoreMock.getDocs.mockImplementation(
      (request: {
        collection?: { name?: string };
        constraints?: { kind: string; field?: string; operation?: string }[];
      }) => {
        if (request.collection?.name === 'teaching_assignments') {
          return Promise.resolve({
            docs: [{ data: () => ({ sessionId: 'brew101-01', uid: 'instructor-uid', status: 'active' }) }],
          });
        }
        const statusFilter = (request.constraints ?? []).find(
          (constraint) => constraint.kind === 'where' && constraint.field === 'status',
        );
        if (statusFilter?.operation === '==') {
          return Promise.resolve({
            docs: [
              weekDocument({
                sessionId: 'brew101-01',
                learnerUid: 'learner-1',
                weekId: 'week1',
                status: 'submitted',
                focus: 'Ratio',
                coffee: 'Konga',
                recipe: '15 g',
                tastingNote: 'Sweet',
                changeMade: 'Grind',
                complete: true,
              }),
            ],
          });
        }
        return Promise.resolve({
          docs: [
            weekDocument({
              sessionId: 'brew101-01',
              learnerUid: 'learner-1',
              weekId: 'week3',
              status: 'approved',
              reviewerNote: 'Good work',
              reviewedAt: { toMillis: () => 2_000 },
              focus: 'Grind',
            }),
          ],
        });
      },
    );

    const access = await loadInstructorAccess('instructor-uid');

    expect(access.state).toBe('assigned');
    if (access.state !== 'assigned') return;
    expect(access.sessions.map((session) => session.id)).toEqual(['brew101-01']);
    expect(access.reviews).toEqual([
      expect.objectContaining({
        sessionId: 'brew101-01',
        learnerUid: 'learner-1',
        weekId: 'week1',
        week: expect.objectContaining({ focus: 'Ratio' }),
      }),
    ]);
    expect(access.history).toEqual([
      expect.objectContaining({
        sessionId: 'brew101-01',
        learnerUid: 'learner-1',
        weekId: 'week3',
        decision: 'approved',
        reviewerNote: 'Good work',
      }),
    ]);
    expect(access.reviewHasMore).toBe(false);
    expect(access.historyHasMore).toBe(false);
  });
});

describe('review paging', () => {
  it('fills a page of ten and reports that more remain', async () => {
    firestoreMock.getDoc.mockImplementation((ref: { path: string }) => {
      if (ref.path.startsWith('access_grants/')) {
        return Promise.resolve({
          exists: () => true,
          data: () => ({ status: 'active', role: 'instructor', personId: 'person-1' }),
        });
      }
      return Promise.resolve({ exists: () => true, data: () => ({ title: 'Brew 101', offeringId: 'brew101' }) });
    });
    firestoreMock.getDocs.mockImplementation((request: { collection?: { name?: string } }) => {
      if (request.collection?.name === 'teaching_assignments') {
        return Promise.resolve({
          docs: [{ data: () => ({ sessionId: 'brew101-01', uid: 'instructor-uid', status: 'active' }) }],
        });
      }
      const docs = Array.from({ length: 11 }, (_, index) =>
        weekDocument({
          sessionId: 'brew101-01',
          learnerUid: `learner-${index}`,
          weekId: 'week1',
          status: 'submitted',
          focus: 'Ratio',
        }),
      );
      return Promise.resolve({ docs });
    });

    const access = await loadInstructorAccess('instructor-uid');

    expect(access.state).toBe('assigned');
    if (access.state !== 'assigned') return;
    expect(access.reviews).toHaveLength(10);
    expect(access.reviewCursor).not.toBeNull();
    expect(access.reviewHasMore).toBe(true);
  });

  it('queries every assigned session separately so the Rules document budget is never shared', async () => {
    const assignments = Array.from({ length: 9 }, (_, index) => ({
      data: () => ({ sessionId: 's' + (index + 1), uid: 'instructor-uid', status: 'active' }),
    }));
    firestoreMock.getDoc.mockImplementation((ref: { path: string }) => {
      if (ref.path.startsWith('access_grants/')) {
        return Promise.resolve({
          exists: () => true,
          data: () => ({ status: 'active', role: 'instructor', personId: 'person-1' }),
        });
      }
      return Promise.resolve({ exists: () => true, data: () => ({ title: 'Session', offeringId: 'brew101' }) });
    });
    firestoreMock.getDocs.mockImplementation((request: { collection?: { name?: string } }) => {
      if (request.collection?.name === 'teaching_assignments') return Promise.resolve({ docs: assignments });
      return Promise.resolve({ docs: [] });
    });

    await loadInstructorAccess('instructor-uid');

    const sessionFilters = firestoreMock.where.mock.calls.filter(
      ([field, operation]) => field === 'sessionId' && operation === '==',
    );
    const queried = new Set(sessionFilters.map(([, , value]) => value));
    expect(queried.size).toBe(9);
    // No query carries more than one session, so no request shares the 20-access budget.
    expect(
      firestoreMock.where.mock.calls.filter(([field, operation]) => field === 'sessionId' && operation === 'in'),
    ).toHaveLength(0);
  });

  it('merges sessions newest first, not session by session', async () => {
    firestoreMock.getDoc.mockImplementation((ref: { path: string }) => {
      if (ref.path.startsWith('access_grants/')) {
        return Promise.resolve({
          exists: () => true,
          data: () => ({ status: 'active', role: 'instructor', personId: 'person-1' }),
        });
      }
      const title = ref.path.includes('s1') ? 'Older session' : 'Newer session';
      return Promise.resolve({ exists: () => true, data: () => ({ title, offeringId: 'brew101' }) });
    });
    firestoreMock.getDocs.mockImplementation(
      (request: {
        collection?: { name?: string };
        constraints?: { kind: string; field?: string; operation?: string }[];
      }) => {
        if (request.collection?.name === 'teaching_assignments') {
          return Promise.resolve({
            docs: [
              { data: () => ({ sessionId: 's1', uid: 'instructor-uid', status: 'active' }) },
              { data: () => ({ sessionId: 's2', uid: 'instructor-uid', status: 'active' }) },
            ],
          });
        }
        const sessionFilter = (request.constraints ?? []).find(
          (constraint) => constraint.kind === 'where' && constraint.field === 'sessionId',
        ) as { value?: string } | undefined;
        const submittedAt = sessionFilter?.value === 's1' ? 1_000 : 2_000;
        return Promise.resolve({
          docs: [
            weekDocument({
              sessionId: sessionFilter?.value ?? 's1',
              learnerUid: 'learner-1',
              weekId: 'week1',
              status: 'submitted',
              focus: 'Ratio',
              submittedAt: { toMillis: () => submittedAt },
            }),
          ],
        });
      },
    );

    const access = await loadInstructorAccess('instructor-uid');

    expect(access.state).toBe('assigned');
    if (access.state !== 'assigned') return;
    expect(access.reviews.map((review) => review.sessionId)).toEqual(['s2', 's1']);
  });

  it('fills the next page from the pool and only fetches more when it runs short', async () => {
    let queueCalls = 0;
    firestoreMock.getDoc.mockImplementation((ref: { path: string }) => {
      if (ref.path.startsWith('access_grants/')) {
        return Promise.resolve({
          exists: () => true,
          data: () => ({ status: 'active', role: 'instructor', personId: 'person-1' }),
        });
      }
      return Promise.resolve({ exists: () => true, data: () => ({ title: 'Brew 101', offeringId: 'brew101' }) });
    });
    firestoreMock.getDocs.mockImplementation(
      (request: {
        collection?: { name?: string };
        constraints?: { kind: string; field?: string; operation?: string }[];
      }) => {
        if (request.collection?.name === 'teaching_assignments') {
          return Promise.resolve({
            docs: [{ data: () => ({ sessionId: 'brew101-01', uid: 'instructor-uid', status: 'active' }) }],
          });
        }
        const isQueue = (request.constraints ?? []).some(
          (constraint) => constraint.kind === 'where' && constraint.field === 'status' && constraint.operation === '==',
        );
        if (!isQueue) return Promise.resolve({ docs: [] });
        queueCalls += 1;
        const count = queueCalls === 1 ? 11 : 1;
        const offset = queueCalls === 1 ? 0 : 10;
        return Promise.resolve({
          docs: Array.from({ length: count }, (_, index) =>
            weekDocument({
              sessionId: 'brew101-01',
              learnerUid: 'learner-' + (offset + index),
              weekId: 'week1',
              status: 'submitted',
              focus: 'Ratio',
              submittedAt: { toMillis: () => 1_000 - (offset + index) },
            }),
          ),
        });
      },
    );

    const access = await loadInstructorAccess('instructor-uid');
    expect(access.state).toBe('assigned');
    if (access.state !== 'assigned') return;
    expect(access.reviews).toHaveLength(10);
    expect(access.reviewHasMore).toBe(true);

    const more = await loadMoreReviews(access.reviewCursor!);

    // The eleventh row was left by the first page's extra-row probe; it comes next.
    expect(more.reviews.map((review) => review.learnerUid)).toEqual(['learner-10']);
    expect(more.hasMore).toBe(false);
    expect(queueCalls).toBe(2);
    expect(firestoreMock.limit).toHaveBeenCalledWith(11);
    expect(firestoreMock.startAfter).toHaveBeenCalledTimes(1);
  });

  it('never shows pooled rows ahead of a session that still has newer unfetched rows', async () => {
    const counters = new Map<string, number>();
    firestoreMock.getDoc.mockImplementation((ref: { path: string }) => {
      if (ref.path.startsWith('access_grants/')) {
        return Promise.resolve({
          exists: () => true,
          data: () => ({ status: 'active', role: 'instructor', personId: 'person-1' }),
        });
      }
      return Promise.resolve({ exists: () => true, data: () => ({ title: 'Brew 101', offeringId: 'brew101' }) });
    });
    firestoreMock.getDocs.mockImplementation(
      (request: {
        collection?: { name?: string };
        constraints?: { kind: string; field?: string; operation?: string; value?: unknown }[];
      }) => {
        if (request.collection?.name === 'teaching_assignments') {
          return Promise.resolve({
            docs: [
              { data: () => ({ sessionId: 's1', uid: 'instructor-uid', status: 'active' }) },
              { data: () => ({ sessionId: 's2', uid: 'instructor-uid', status: 'active' }) },
            ],
          });
        }
        const constraints = request.constraints ?? [];
        const isQueue = constraints.some(
          (constraint) => constraint.kind === 'where' && constraint.field === 'status' && constraint.operation === '==',
        );
        if (!isQueue) return Promise.resolve({ docs: [] });
        const session = constraints.find(
          (constraint) => constraint.kind === 'where' && constraint.field === 'sessionId',
        )?.value as string;
        const call = (counters.get(session) ?? 0) + 1;
        counters.set(session, call);
        // s1 holds 100..80, s2 holds 60..40; page one should be s1's 100..91 only.
        const start = session === 's1' ? (call === 1 ? 100 : 90) : call === 1 ? 60 : 50;
        return Promise.resolve({
          docs: Array.from({ length: 11 }, (_, index) =>
            weekDocument({
              sessionId: session,
              learnerUid: 'learner-' + session,
              weekId: 'week1',
              status: 'submitted',
              focus: String(start - index),
              submittedAt: { toMillis: () => start - index },
            }),
          ),
        });
      },
    );

    const access = await loadInstructorAccess('instructor-uid');
    expect(access.state).toBe('assigned');
    if (access.state !== 'assigned') return;
    expect(access.reviews.map((review) => Number(review.week.focus))).toEqual(
      Array.from({ length: 10 }, (_, index) => 100 - index),
    );

    const more = await loadMoreReviews(access.reviewCursor!);

    // Newer rows from s1 must come before s2's page-one leftovers.
    expect(more.reviews.map((review) => Number(review.week.focus))).toEqual(
      Array.from({ length: 10 }, (_, index) => 90 - index),
    );
    expect(more.hasMore).toBe(true);
  });

  it('keeps the other sessions when one query fails, and warns instead of failing silently', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    firestoreMock.getDoc.mockImplementation((ref: { path: string }) => {
      if (ref.path.startsWith('access_grants/')) {
        return Promise.resolve({
          exists: () => true,
          data: () => ({ status: 'active', role: 'instructor', personId: 'person-1' }),
        });
      }
      return Promise.resolve({ exists: () => true, data: () => ({ title: 'Brew 101', offeringId: 'brew101' }) });
    });
    firestoreMock.getDocs.mockImplementation(
      (request: {
        collection?: { name?: string };
        constraints?: { kind: string; field?: string; operation?: string; value?: unknown }[];
      }) => {
        if (request.collection?.name === 'teaching_assignments') {
          return Promise.resolve({
            docs: [
              { data: () => ({ sessionId: 's1', uid: 'instructor-uid', status: 'active' }) },
              { data: () => ({ sessionId: 's2', uid: 'instructor-uid', status: 'active' }) },
            ],
          });
        }
        const constraints = request.constraints ?? [];
        const isQueue = constraints.some(
          (constraint) => constraint.kind === 'where' && constraint.field === 'status' && constraint.operation === '==',
        );
        if (!isQueue) return Promise.resolve({ docs: [] });
        const session = constraints.find(
          (constraint) => constraint.kind === 'where' && constraint.field === 'sessionId',
        )?.value;
        if (session === 's2') return Promise.reject(new Error('permission-denied'));
        return Promise.resolve({
          docs: [
            weekDocument({
              sessionId: 's1',
              learnerUid: 'learner-1',
              weekId: 'week1',
              status: 'submitted',
              focus: 'Ratio',
              submittedAt: { toMillis: () => 1_000 },
            }),
          ],
        });
      },
    );

    const access = await loadInstructorAccess('instructor-uid');

    expect(access.state).toBe('assigned');
    if (access.state !== 'assigned') return;
    expect(access.reviews.map((review) => review.sessionId)).toEqual(['s1']);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
