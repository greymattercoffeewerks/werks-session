import {
  collection,
  collectionGroup,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  startAfter,
  updateDoc,
  where,
  type QueryConstraint,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { firestore } from './firebase';
import type { OfferingKind } from '../types';
import { hasPracticeRecord, parseOfferingKind } from './offering';
import { practiceWeek, practiceWeekIds, type PracticeWeek, type PracticeWeekId } from './practice';

/** The queue and history show ten weeks at a time, merged across sessions. */
export const reviewPageSize = 10;

export type InstructorReview = {
  sessionId: string;
  learnerUid: string;
  weekId: PracticeWeekId;
  week: PracticeWeek;
};

/** A week the instructor already approved or returned. */
export type InstructorHistoryEntry = {
  sessionId: string;
  learnerUid: string;
  weekId: PracticeWeekId;
  week: PracticeWeek;
  decision: 'approved' | 'returned';
  reviewerNote: string;
  reviewedAt?: unknown;
};

export type InstructorSession = {
  id: string;
  title: string;
  /** Set by staff on the session document. Null for sessions seeded before the field existed. */
  offeringId: OfferingKind | null;
};

type Sortable<T> = { item: T; sortAt: number };

/** One session's paging state: how far its query got, plus rows fetched but not yet shown. */
type SessionBuffer<T> = {
  sessionId: string;
  cursor: QueryDocumentSnapshot | null;
  hasMore: boolean;
  buffer: Sortable<T>[];
};

type PagedState<T> = { sessions: SessionBuffer<T>[] };

export type ReviewCursor = PagedState<InstructorReview>;
export type HistoryCursor = PagedState<InstructorHistoryEntry>;

export type InstructorAccess =
  | { state: 'not_instructor' }
  | {
      state: 'assigned';
      sessions: InstructorSession[];
      reviews: InstructorReview[];
      history: InstructorHistoryEntry[];
      reviewCursor: ReviewCursor | null;
      historyCursor: HistoryCursor | null;
      reviewHasMore: boolean;
      historyHasMore: boolean;
      reviewFailed: boolean;
      historyFailed: boolean;
    };

export type InstructorReport = 'approved' | 'returned';

function nonBlankString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function databaseOrThrow() {
  if (!firestore) {
    throw new Error('Firebase is not configured.');
  }
  return firestore;
}

function db() {
  return databaseOrThrow();
}

function millis(value: unknown): number {
  if (
    value &&
    typeof value === 'object' &&
    'toMillis' in value &&
    typeof (value as { toMillis: () => number }).toMillis === 'function'
  ) {
    const time = (value as { toMillis: () => number }).toMillis();
    return Number.isFinite(time) ? time : 0;
  }
  return 0;
}

function sessionIds(sessions: InstructorSession[]): string[] {
  // Practice sessions come first so the earliest queries are the ones that matter most.
  return [...sessions]
    .sort((a, b) => Number(hasPracticeRecord(b.offeringId)) - Number(hasPracticeRecord(a.offeringId)))
    .map((session) => session.id);
}

function parseWeek(
  snapshot: QueryDocumentSnapshot,
): { sessionId: string; learnerUid: string; weekId: PracticeWeekId; week: PracticeWeek } | null {
  const data = snapshot.data();
  const sessionId = data.sessionId;
  const learnerUid = data.learnerUid;
  const weekId = data.weekId;
  if (
    !nonBlankString(sessionId) ||
    !nonBlankString(learnerUid) ||
    !practiceWeekIds.includes(weekId as PracticeWeekId)
  ) {
    return null;
  }
  return { sessionId, learnerUid, weekId: weekId as PracticeWeekId, week: practiceWeek(data) };
}

function parseReview(snapshot: QueryDocumentSnapshot): Sortable<InstructorReview> | null {
  const review = parseWeek(snapshot);
  return review ? { item: review, sortAt: millis(snapshot.data().submittedAt) } : null;
}

function parseHistory(snapshot: QueryDocumentSnapshot): Sortable<InstructorHistoryEntry> | null {
  const entry = parseWeek(snapshot);
  const status = snapshot.data().status;
  const reviewerNote = snapshot.data().reviewerNote;
  if (!entry || (status !== 'approved' && status !== 'returned') || !nonBlankString(reviewerNote)) {
    return null;
  }
  return {
    item: {
      ...entry,
      decision: status,
      reviewerNote,
      ...(snapshot.data().reviewedAt ? { reviewedAt: snapshot.data().reviewedAt } : {}),
    },
    sortAt: millis(snapshot.data().reviewedAt),
  };
}

// One query per session. The Rules read that session's assignment document on every list
// request, and a single request may perform only 20 document accesses, so an `in` query
// over many sessions used to be refused at ten. Per-session requests each get their own
// budget, and the buffers below merge them into one newest-first stream.
//
// Each query fetches one row beyond the page: that extra row proves whether another page
// exists, and the cursor stops on the last shown row so the extra row is not skipped.
function queueQuery(sessionId: string, cursor: QueryDocumentSnapshot | null) {
  const constraints: QueryConstraint[] = [
    where('sessionId', '==', sessionId),
    where('status', '==', 'submitted'),
    orderBy('submittedAt', 'desc'),
  ];
  if (cursor) constraints.push(startAfter(cursor));
  constraints.push(limit(reviewPageSize + 1));
  return query(collectionGroup(db(), 'weeks'), ...constraints);
}

function historyQuery(sessionId: string, cursor: QueryDocumentSnapshot | null) {
  const constraints: QueryConstraint[] = [
    where('sessionId', '==', sessionId),
    where('status', 'in', ['approved', 'returned']),
    orderBy('reviewedAt', 'desc'),
  ];
  if (cursor) constraints.push(startAfter(cursor));
  constraints.push(limit(reviewPageSize + 1));
  return query(collectionGroup(db(), 'weeks'), ...constraints);
}

type FetchedPage<T> = {
  sessionId: string;
  cursor: QueryDocumentSnapshot | null;
  hasMore: boolean;
  items: Sortable<T>[];
  ok: boolean;
};

async function fetchQueuePage(
  sessionId: string,
  cursor: QueryDocumentSnapshot | null,
): Promise<FetchedPage<InstructorReview>> {
  const page = await getDocs(queueQuery(sessionId, cursor));
  const visible = page.docs.slice(0, reviewPageSize);
  return {
    sessionId,
    cursor: visible.at(-1) ?? null,
    hasMore: page.docs.length > reviewPageSize,
    items: visible.map(parseReview).filter((item): item is Sortable<InstructorReview> => item !== null),
    ok: true,
  };
}

async function fetchHistoryPage(
  sessionId: string,
  cursor: QueryDocumentSnapshot | null,
): Promise<FetchedPage<InstructorHistoryEntry>> {
  const page = await getDocs(historyQuery(sessionId, cursor));
  const visible = page.docs.slice(0, reviewPageSize);
  return {
    sessionId,
    cursor: visible.at(-1) ?? null,
    hasMore: page.docs.length > reviewPageSize,
    items: visible.map(parseHistory).filter((item): item is Sortable<InstructorHistoryEntry> => item !== null),
    ok: true,
  };
}

function failedPage<T>(sessionId: string): FetchedPage<T> {
  return { sessionId, cursor: null, hasMore: false, items: [], ok: false };
}

/** A session whose query fails is skipped; the whole page only fails if every query does. */
async function firstState<T>(
  ids: string[],
  fetchPage: (sessionId: string, cursor: QueryDocumentSnapshot | null) => Promise<FetchedPage<T>>,
): Promise<PagedState<T>> {
  if (ids.length === 0) return { sessions: [] };
  const results = await Promise.all(
    ids.map((id) =>
      fetchPage(id, null).catch(() => {
        console.warn('A review query failed; that session is skipped on this page.');
        return failedPage<T>(id);
      }),
    ),
  );
  if (!results.some((result) => result.ok)) {
    throw new Error('Could not load the instructor page.');
  }
  return {
    sessions: results.map((result) => ({
      sessionId: result.sessionId,
      cursor: result.cursor,
      hasMore: result.hasMore,
      buffer: result.items,
    })),
  };
}

/**
 * Emit the newest rows across all sessions. Before each pick, every session that can still
 * yield rows has its head in a buffer, so an unfetched page can never be skipped by rows
 * already pooled from another session. Only the session just consumed is refilled.
 */
async function takePage<T>(
  state: PagedState<T>,
  fetchPage: (sessionId: string, cursor: QueryDocumentSnapshot | null) => Promise<FetchedPage<T>>,
): Promise<{ items: T[]; cursor: PagedState<T>; hasMore: boolean }> {
  const sessions = state.sessions.map((session) => ({ ...session, buffer: [...session.buffer] }));
  const items: T[] = [];
  let refillAttempts = 0;
  let refillFailures = 0;

  while (items.length < reviewPageSize) {
    await Promise.all(
      sessions.map(async (session) => {
        if (session.buffer.length > 0 || !session.hasMore) return;
        refillAttempts += 1;
        try {
          const page = await fetchPage(session.sessionId, session.cursor);
          session.buffer = page.items;
          session.cursor = page.cursor;
          session.hasMore = page.hasMore;
        } catch {
          // Drop only this session rather than hiding every other session's rows.
          refillFailures += 1;
          console.warn('A review query failed; that session is skipped on this page.');
          session.hasMore = false;
        }
      }),
    );

    let pick = -1;
    sessions.forEach((session, index) => {
      if (session.buffer.length === 0) return;
      if (pick === -1 || session.buffer[0].sortAt > sessions[pick].buffer[0].sortAt) {
        pick = index;
      }
    });
    if (pick === -1) break;
    items.push(sessions[pick].buffer.shift()!.item);
  }

  if (items.length === 0 && refillAttempts > 0 && refillFailures === refillAttempts) {
    throw new Error('Could not load more.');
  }

  const hasMore =
    items.length === reviewPageSize && sessions.some((session) => session.buffer.length > 0 || session.hasMore);
  return { items, cursor: { sessions }, hasMore };
}

export async function loadInstructorAccess(uid: string): Promise<InstructorAccess> {
  const database = databaseOrThrow();
  const grant = await getDoc(doc(database, 'access_grants', uid));
  if (!grant.exists() || grant.data().status !== 'active' || grant.data().role !== 'instructor') {
    return { state: 'not_instructor' };
  }

  const assignments = await getDocs(
    query(collection(database, 'teaching_assignments'), where('uid', '==', uid), where('status', '==', 'active')),
  );

  const sessions = await Promise.all(
    assignments.docs.map(async (assignment) => {
      const sessionId = assignment.data().sessionId;
      if (!nonBlankString(sessionId)) {
        return null;
      }
      const session = await getDoc(doc(database, 'sessions', sessionId));
      if (!session.exists()) {
        return null;
      }
      const { title, offeringId } = session.data();
      return {
        id: sessionId,
        title: nonBlankString(title) ? title : 'Assigned session',
        offeringId: parseOfferingKind(offeringId),
      };
    }),
  );

  const assigned = sessions.filter((session): session is InstructorSession => session !== null);
  const ids = sessionIds(assigned);
  if (ids.length === 0) {
    return {
      state: 'assigned',
      sessions: assigned,
      reviews: [],
      history: [],
      reviewCursor: null,
      historyCursor: null,
      reviewHasMore: false,
      historyHasMore: false,
      reviewFailed: false,
      historyFailed: false,
    };
  }

  const [reviewResult, historyResult] = await Promise.allSettled([
    firstState(ids, fetchQueuePage),
    firstState(ids, fetchHistoryPage),
  ]);
  if (reviewResult.status === 'rejected' && historyResult.status === 'rejected') {
    throw reviewResult.reason;
  }

  const reviews =
    reviewResult.status === 'fulfilled'
      ? await takePage(reviewResult.value, fetchQueuePage)
      : { items: [] as InstructorReview[], cursor: null, hasMore: false };
  const history =
    historyResult.status === 'fulfilled'
      ? await takePage(historyResult.value, fetchHistoryPage)
      : { items: [] as InstructorHistoryEntry[], cursor: null, hasMore: false };

  return {
    state: 'assigned',
    sessions: assigned,
    reviews: reviews.items,
    history: history.items,
    reviewCursor: reviews.cursor,
    historyCursor: history.cursor,
    reviewHasMore: reviews.hasMore,
    historyHasMore: history.hasMore,
    reviewFailed: reviewResult.status === 'rejected',
    historyFailed: historyResult.status === 'rejected',
  };
}

export async function loadMoreReviews(
  cursor: ReviewCursor,
): Promise<{ reviews: InstructorReview[]; cursor: ReviewCursor; hasMore: boolean }> {
  const next = await takePage(cursor, fetchQueuePage);
  return { reviews: next.items, cursor: next.cursor, hasMore: next.hasMore };
}

export async function loadMoreHistory(
  cursor: HistoryCursor,
): Promise<{ history: InstructorHistoryEntry[]; cursor: HistoryCursor; hasMore: boolean }> {
  const next = await takePage(cursor, fetchHistoryPage);
  return { history: next.items, cursor: next.cursor, hasMore: next.hasMore };
}

export async function reviewPracticeWeek(
  sessionId: string,
  learnerUid: string,
  weekId: PracticeWeekId,
  decision: InstructorReport,
  reviewerNote: string,
): Promise<void> {
  const trimmedNote = reviewerNote.trim();
  if (!trimmedNote) {
    throw new Error('Feedback is required before review.');
  }

  await updateDoc(doc(databaseOrThrow(), 'sessions', sessionId, 'challenges', learnerUid, 'weeks', weekId), {
    status: decision,
    reviewerNote: trimmedNote,
    // Rules require reviewedAt to equal the server time of the review.
    reviewedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}
