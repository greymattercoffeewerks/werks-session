import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { User } from 'firebase/auth';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InstructorShell } from '../../src/access/InstructorPages';
import type { InstructorAccess } from '../../src/lib/instructor-access';

const account = { uid: 'instructor-uid', email: 'host@example.com', displayName: 'Firdaus' } as unknown as User;

const session = { id: 'brew101-01', title: 'Brew 101', offeringId: 'brew101' as const };

const week = {
  focus: 'Ratio',
  coffee: 'Konga',
  recipe: '15 g : 250 g',
  tastingNote: 'Sweet',
  changeMade: 'Grind finer',
  complete: true,
  status: 'submitted' as const,
};

const access = (overrides: Partial<Extract<InstructorAccess, { state: 'assigned' }>> = {}) =>
  ({
    state: 'assigned',
    sessions: [session],
    reviews: [],
    history: [],
    reviewCursor: null,
    historyCursor: null,
    reviewHasMore: false,
    historyHasMore: false,
    reviewFailed: false,
    historyFailed: false,
    ...overrides,
  }) as Extract<InstructorAccess, { state: 'assigned' }>;

function renderShell(options: {
  path?: string;
  access?: Partial<Extract<InstructorAccess, { state: 'assigned' }>>;
  loadingMore?: 'reviews' | 'history' | null;
  onLoadMoreReviews?: () => void;
  onLoadMoreHistory?: () => void;
}) {
  window.history.replaceState({}, '', options.path ?? '/instructor');
  return render(
    <InstructorShell
      access={access(options.access)}
      account={account}
      error=""
      loadingMore={options.loadingMore ?? null}
      onLoadMoreReviews={options.onLoadMoreReviews ?? (() => undefined)}
      onLoadMoreHistory={options.onLoadMoreHistory ?? (() => undefined)}
      onReviewed={() => undefined}
      onSignOut={() => undefined}
    />,
  );
}

afterEach(() => {
  cleanup();
  window.history.replaceState({}, '', '/');
});

describe('InstructorShell', () => {
  it('counts one waiting week in the singular', () => {
    renderShell({ access: { reviews: [{ sessionId: session.id, learnerUid: 'learner-1', weekId: 'week1', week }] } });

    expect(screen.getByText('1 week is waiting.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Review (1)' })).toBeInTheDocument();
  });

  it('marks a full page with a plus and plural count', () => {
    const reviews = Array.from({ length: 12 }, (_, index) => ({
      sessionId: session.id,
      learnerUid: `learner-${index}`,
      weekId: 'week1' as const,
      week,
    }));

    renderShell({ access: { reviews, reviewHasMore: true } });

    expect(screen.getByText('12+ weeks are waiting.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Review (12+)' })).toBeInTheDocument();
  });

  it('says the queue could not be loaded instead of claiming it is empty', () => {
    renderShell({ path: '/instructor/review', access: { reviewFailed: true } });

    expect(screen.getByRole('heading', { name: 'We could not load the waiting weeks.' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'No submitted weeks are waiting.' })).not.toBeInTheDocument();
  });

  it('says the reviewed history could not be loaded', () => {
    renderShell({ path: '/instructor/review', access: { historyFailed: true } });

    expect(screen.getByText('We could not load the review history. Reload the page to try again.')).toBeInTheDocument();
  });

  it('offers and runs Load more reviews', () => {
    const onLoadMoreReviews = vi.fn();
    const reviews = Array.from({ length: 10 }, (_, index) => ({
      sessionId: session.id,
      learnerUid: `learner-${index}`,
      weekId: 'week1' as const,
      week,
    }));

    renderShell({ path: '/instructor/review', access: { reviews, reviewHasMore: true }, onLoadMoreReviews });

    fireEvent.click(screen.getByRole('button', { name: 'Load more reviews' }));

    expect(onLoadMoreReviews).toHaveBeenCalledTimes(1);
  });

  it('shows a loading label and disables both buttons while a page loads', () => {
    const reviews = Array.from({ length: 10 }, (_, index) => ({
      sessionId: session.id,
      learnerUid: `learner-${index}`,
      weekId: 'week1' as const,
      week,
    }));
    const history = [
      {
        sessionId: session.id,
        learnerUid: 'learner-1',
        weekId: 'week1' as const,
        week,
        decision: 'approved' as const,
        reviewerNote: 'Good work',
      },
    ];

    renderShell({
      path: '/instructor/review',
      access: { reviews, reviewHasMore: true, history, historyHasMore: true },
      loadingMore: 'reviews',
    });

    expect(screen.getByRole('button', { name: 'Loading…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Load more history' })).toBeDisabled();
  });

  it('offers and runs Load more history', () => {
    const onLoadMoreHistory = vi.fn();
    const history = [
      {
        sessionId: session.id,
        learnerUid: 'learner-1',
        weekId: 'week1' as const,
        week,
        decision: 'returned' as const,
        reviewerNote: 'Try again',
      },
    ];

    renderShell({ path: '/instructor/review', access: { history, historyHasMore: true }, onLoadMoreHistory });

    expect(screen.getByText('Returned')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Load more history' }));

    expect(onLoadMoreHistory).toHaveBeenCalledTimes(1);
  });
});

describe('InstructorShell nights and groups', () => {
  it('says when no cupping session is assigned', () => {
    renderShell({ path: '/instructor/nights' });

    expect(screen.getByText('No Public Cupping sessions are assigned to you.')).toBeInTheDocument();
  });

  it('refuses a night that is not assigned', () => {
    renderShell({
      path: '/instructor/nights/someone-elses-night',
      access: { sessions: [{ id: 'cupping-01', title: 'Public Cupping', offeringId: 'cupping' }] },
    });

    expect(screen.getByText('That night is not assigned to you.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'All nights' })).toBeInTheDocument();
  });

  it('falls back to a generic session title for an unknown deadline', () => {
    renderShell({
      path: '/instructor/review',
      access: {
        reviews: [{ sessionId: 'gone', learnerUid: 'learner-1', weekId: 'week1', week }],
      },
    });

    expect(screen.getByRole('heading', { name: 'Assigned session' })).toBeInTheDocument();
  });
});
