import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const authMock = vi.hoisted(() => ({
  observeAccount: vi.fn((callback: (user: null) => void) => {
    callback(null);
    return () => undefined;
  }),
  signInWithGoogle: vi.fn(),
  signOut: vi.fn(),
  authErrorMessage: vi.fn(() => 'We could not complete sign-in. Please try again or contact Werks Sessions.'),
}));

const learnerAccessMock = vi.hoisted(() => ({
  loadLearnerAccess: vi.fn(),
}));

const instructorAccessMock = vi.hoisted(() => ({
  loadInstructorAccess: vi.fn(() => Promise.resolve({ state: 'not_instructor' })),
  reviewPracticeWeek: vi.fn(),
}));

const practiceMock = vi.hoisted(() => ({
  loadPracticeChallenge: vi.fn(() => Promise.resolve(null)),
  startPracticeChallenge: vi.fn(),
  savePracticeWeek: vi.fn(),
  submitPracticeWeek: vi.fn(),
  practiceWeekIds: ['week1', 'week2', 'week3', 'week4'],
}));

const sessionGuideMock = vi.hoisted(() => ({
  loadSessionGuide: vi.fn(() => Promise.resolve(null)),
}));

const nightMock = vi.hoisted(() => ({
  loadNightRecord: vi.fn(() => Promise.resolve(null)),
  saveNightRecord: vi.fn(() => Promise.resolve()),
}));

vi.mock('../../src/lib/night-record', () => nightMock);
const scheduleMock = vi.hoisted(() => ({
  loadPublicSchedule: vi.fn(() => Promise.resolve([] as unknown[])),
  loadPublicScheduleForEditing: vi.fn(() => Promise.resolve([] as unknown[])),
  savePublicSchedule: vi.fn(() => Promise.resolve()),
}));

vi.mock('../../src/lib/schedule', () => scheduleMock);
vi.mock('../../src/lib/google-auth', () => authMock);
vi.mock('../../src/lib/session-guide', () => sessionGuideMock);
vi.mock('../../src/lib/instructor-access', () => instructorAccessMock);
vi.mock('../../src/lib/learner-access', () => learnerAccessMock);
vi.mock('../../src/lib/practice', () => practiceMock);
import App from '../../src/App';
import { parseNightRecord } from '../../src/lib/night-record-model';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  // Night stubs are overridden per test; reset them to their defaults so one test's stored
  // record (for example another host's read-only night) cannot leak into the next.
  nightMock.loadNightRecord.mockReset().mockResolvedValue(null);
  nightMock.saveNightRecord.mockReset().mockResolvedValue(undefined);
  window.history.replaceState({}, '', '/');
});

/** The instructor pages are routes; move to one the way a person would, by its link. */
const openInstructorTab = async (name: 'Overview' | 'Review' | 'Nights' | 'Dates') => {
  const pattern = new RegExp(`^${name}`);
  fireEvent.click(await screen.findByRole('link', { name: pattern }));
  await waitFor(() => expect(screen.getByRole('link', { name: pattern })).toHaveAttribute('aria-current', 'page'), {
    timeout: 3000,
  });
};

describe('portal navigation and interest registration', () => {
  it('does not expose a learner workspace or demo role switching on the public page', () => {
    render(<App />);
    expect(screen.getByRole('link', { name: 'Learner access' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'My practice' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Teach' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Manage' })).not.toBeInTheDocument();
  });

  it('turns the small-screen navigation into one disclosure with a large target', () => {
    render(<App />);
    const toggle = screen.getByRole('button', { name: 'Open menu' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveAttribute('aria-controls', 'primary-nav');

    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Close menu' })).toHaveAttribute('aria-expanded', 'true');

    fireEvent.click(screen.getByRole('link', { name: 'Sessions' }));
    expect(screen.getByRole('button', { name: 'Open menu' })).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Open menu' })).toHaveAttribute('aria-expanded', 'false');

    // Closing while focus is inside the panel must not drop focus on the body.
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }));
    screen.getByRole('link', { name: 'Learner access' }).focus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Open menu' })).toHaveFocus();
  });

  it('shows a public evening teaser on Public Cupping only, without the learner-only guide detail', () => {
    const app = render(<App />);
    const teasers = app.container.querySelectorAll('details.offering-teaser');
    expect(teasers).toHaveLength(1);
    const cuppingCard = app.getByRole('heading', { name: 'Public Cupping' }).closest('article')!;
    const teaser = within(cuppingCard).getByText('How the evening runs').closest('details')!;
    expect(teaser).toBeInTheDocument();
    expect(within(teaser).getAllByRole('listitem')).toHaveLength(4);
    const brewCard = app.getByRole('heading', { name: 'Brew 101' }).closest('article')!;
    expect(within(brewCard).queryByText('How the evening runs')).not.toBeInTheDocument();
    const text = app.container.textContent ?? '';
    // Structural markers only: never put the gated vocabulary itself in this public repository.
    ['triangle', 'tasting card', 'words for what you taste', '0:30', '1:15'].forEach((guideOnly) => {
      expect(text.toLowerCase()).not.toContain(guideOnly);
    });
  });

  it('creates a staff-operated email enquiry for the selected offering', () => {
    const app = render(<App />);
    fireEvent.change(app.getByLabelText('Choose a session'), { target: { value: 'brew101' } });
    const enquiryLink = app.getByRole('link', { name: 'Ask about Brew 101' });
    expect(enquiryLink).toHaveAttribute('href', expect.stringContaining('mailto:greymatter.cw@outlook.com'));
    expect(enquiryLink).toHaveAttribute('href', expect.stringContaining('Ask%20about%20Brew%20101'));
  });

  it('shows Barista 101 as a public offer card with a teaser-free, enquiry-only flow', () => {
    const app = render(<App />);
    const card = app.getByRole('heading', { name: 'Barista 101' }).closest('article')!;
    expect(within(card).getByText(/not an sca-certified course/i)).toBeInTheDocument();
    expect(within(card).queryByText('How the evening runs')).not.toBeInTheDocument();
    fireEvent.change(app.getByLabelText('Choose a session'), { target: { value: 'barista101' } });
    expect(app.getByRole('link', { name: 'Ask about Barista 101' })).toHaveAttribute(
      'href',
      expect.stringContaining('Ask%20about%20Barista%20101'),
    );
    const text = (app.container.textContent ?? '').toLowerCase();
    // Structural markers only: the method, run sheet and cards are learner-only.
    ['dial-in card', 'station sequence', 'fault', 'shot log', 'backflush'].forEach((guideOnly) =>
      expect(text).not.toContain(guideOnly),
    );
  });

  it('offers Google sign-in without promising self-service learner access', async () => {
    render(<App />);
    fireEvent.click(screen.getByRole('link', { name: 'Learner access' }));

    const button = await screen.findByRole('button', { name: 'Continue with Google' });
    expect(screen.getByRole('heading', { name: 'Learner access follows a confirmed booking.' })).toBeInTheDocument();
    expect(screen.getByText(/Signing in does not create a place or learner access\./)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Contact Werks Sessions' })).toHaveAttribute(
      'href',
      expect.stringContaining('mailto:greymatter.cw@outlook.com'),
    );

    fireEvent.click(button);
    expect(authMock.signInWithGoogle).toHaveBeenCalledTimes(1);
  });

  it('shows only staff-confirmed sessions and lets a granted learner start a practice draft', async () => {
    authMock.observeAccount.mockImplementationOnce((callback: (user: { uid: string; email: string }) => void) => {
      callback({ uid: 'learner-uid', email: 'maya@example.com' });
      return () => undefined;
    });
    learnerAccessMock.loadLearnerAccess.mockResolvedValueOnce({
      state: 'confirmed',
      sessions: [{ id: 'brew101-01', title: 'Manual Brew Foundations' }],
    });

    render(<App />);
    fireEvent.click(screen.getByRole('link', { name: 'Learner access' }));

    expect(await screen.findByRole('heading', { name: 'Your Brew 101 table.' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Manual Brew Foundations' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Keep the next four cups useful.' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start my practice' })).toBeInTheDocument();
    expect(learnerAccessMock.loadLearnerAccess).toHaveBeenCalledWith('learner-uid');
  });

  it('starts an owned draft and reveals the four editable week records', async () => {
    authMock.observeAccount.mockImplementationOnce((callback: (user: { uid: string; email: string }) => void) => {
      callback({ uid: 'learner-uid', email: 'maya@example.com' });
      return () => undefined;
    });
    learnerAccessMock.loadLearnerAccess.mockResolvedValueOnce({
      state: 'confirmed',
      sessions: [{ id: 'brew101-01', title: 'Manual Brew Foundations' }],
    });
    practiceMock.loadPracticeChallenge.mockResolvedValueOnce(null);
    practiceMock.startPracticeChallenge.mockResolvedValueOnce({
      status: 'in_progress',
      weeks: {
        week1: { focus: '', coffee: '', recipe: '', tastingNote: '', changeMade: '', complete: false, status: 'draft' },
        week2: { focus: '', coffee: '', recipe: '', tastingNote: '', changeMade: '', complete: false, status: 'draft' },
        week3: { focus: '', coffee: '', recipe: '', tastingNote: '', changeMade: '', complete: false, status: 'draft' },
        week4: { focus: '', coffee: '', recipe: '', tastingNote: '', changeMade: '', complete: false, status: 'draft' },
      },
    });

    render(<App />);
    fireEvent.click(screen.getByRole('link', { name: 'Learner access' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Start my practice' }));

    expect(await screen.findAllByLabelText('Focus')).toHaveLength(4);
    expect(screen.getAllByLabelText('This week is complete')).toHaveLength(4);
    expect(screen.getAllByRole('button', { name: 'Save week' })).toHaveLength(4);
    const weekOne = screen.getByRole('group', { name: 'Week 1 Notice the cup' });
    expect(within(weekOne).getByRole('button', { name: 'Submit week 1' })).toBeDisabled();
    fireEvent.change(within(weekOne).getByLabelText('Focus'), { target: { value: 'Ratio' } });
    fireEvent.change(within(weekOne).getByLabelText('Coffee'), { target: { value: 'Konga' } });
    fireEvent.change(within(weekOne).getByLabelText('Recipe'), { target: { value: '15 g : 250 g' } });
    fireEvent.change(within(weekOne).getByLabelText('What you tasted'), { target: { value: 'Sweet and clear.' } });
    fireEvent.change(within(weekOne).getByLabelText('One change'), { target: { value: 'Grind finer' } });
    fireEvent.click(within(weekOne).getByLabelText('This week is complete'));
    expect(within(weekOne).getByRole('button', { name: 'Submit week 1' })).toBeEnabled();
    fireEvent.click(within(weekOne).getByRole('button', { name: 'Save week' }));
    expect(await screen.findByText('Week 1 draft saved.')).toBeInTheDocument();
    expect(practiceMock.savePracticeWeek).toHaveBeenCalledWith(
      'brew101-01',
      'learner-uid',
      'week1',
      expect.objectContaining({ focus: 'Ratio' }),
    );
    fireEvent.click(within(weekOne).getByRole('button', { name: 'Submit week 1' }));
    expect(
      await screen.findByText('Week 1 submitted. It is now locked while your instructor responds.'),
    ).toBeInTheDocument();
    expect(practiceMock.submitPracticeWeek).toHaveBeenCalledWith(
      'brew101-01',
      'learner-uid',
      'week1',
      expect.objectContaining({ focus: 'Ratio', complete: true }),
    );
    expect(practiceMock.startPracticeChallenge).toHaveBeenCalledWith('brew101-01', 'learner-uid');
  });

  it('lets an assigned instructor review one submitted week with feedback', async () => {
    const submittedWeek = {
      focus: 'Ratio',
      coffee: 'Konga',
      recipe: '15 g : 250 g',
      tastingNote: 'Sweet and clear.',
      changeMade: 'Grind finer',
      complete: true,
      status: 'submitted',
    };
    signInAsInstructor({
      sessions: [{ id: 'brew101-01', title: 'Manual Brew Foundations', offeringId: 'brew101' }],
      reviews: [{ sessionId: 'brew101-01', learnerUid: 'learner-uid', weekId: 'week1', week: submittedWeek }],
    });
    instructorAccessMock.reviewPracticeWeek.mockResolvedValueOnce(undefined);

    render(<App />);
    fireEvent.click(screen.getByRole('link', { name: 'Learner access' }));
    await openInstructorTab('Review');

    expect(await screen.findByRole('heading', { name: 'Manual Brew Foundations' })).toBeInTheDocument();
    expect(screen.getByText('Sweet and clear.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Feedback for the learner'), {
      target: { value: 'Clear observation. Keep this ratio for one more brew.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Approve week 1' }));

    expect(await screen.findByRole('heading', { name: 'No submitted weeks are waiting.' })).toBeInTheDocument();
    expect(await screen.findByText('Approved')).toBeInTheDocument();
    expect(instructorAccessMock.reviewPracticeWeek).toHaveBeenCalledWith(
      'brew101-01',
      'learner-uid',
      'week1',
      'approved',
      'Clear observation. Keep this ratio for one more brew.',
    );
  });

  const submittedWeek = {
    focus: 'Ratio',
    coffee: 'Konga',
    recipe: '15 g : 250 g',
    tastingNote: 'Sweet and clear.',
    changeMade: 'Grind finer',
    complete: true,
    status: 'submitted',
  };
  const waitingSession = { id: 'brew101-01', title: 'Manual Brew Foundations', offeringId: 'brew101' };
  const waitingReviews = [{ sessionId: 'brew101-01', learnerUid: 'learner-uid', weekId: 'week1', week: submittedWeek }];

  it('reports a failed queue instead of saying nothing is waiting', async () => {
    signInAsInstructor({ reviewFailed: true });

    render(<App />);
    fireEvent.click(screen.getByRole('link', { name: 'Learner access' }));

    expect(await screen.findByRole('heading', { name: 'What needs you now.' })).toBeInTheDocument();
    expect(screen.getByText('Could not load the queue.')).toBeInTheDocument();

    await openInstructorTab('Review');
    expect(await screen.findByRole('heading', { name: 'We could not load the waiting weeks.' })).toBeInTheDocument();
  });

  it('opens the review page directly from a deep link', async () => {
    window.history.replaceState({}, '', '/instructor/review');
    signInAsInstructor({ sessions: [waitingSession], reviews: waitingReviews });

    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Review.' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Week 1: Notice the cup' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Review/ })).toHaveAttribute('aria-current', 'page');
  });

  it('sends a learner away from an instructor URL and never renders instructor UI', async () => {
    window.history.replaceState({}, '', '/instructor/review');
    authMock.observeAccount.mockImplementationOnce((callback: (user: { uid: string; email: string }) => void) => {
      callback({ uid: 'learner-uid', email: 'maya@example.com' });
      return () => undefined;
    });
    learnerAccessMock.loadLearnerAccess.mockResolvedValueOnce({ state: 'pending' });
    instructorAccessMock.loadInstructorAccess.mockResolvedValueOnce({ state: 'not_instructor' });

    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Access is being arranged.' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'What needs you now.' })).not.toBeInTheDocument();
    expect(window.location.pathname).toBe('/access');
  });

  it('keeps a half-typed review when switching tabs', async () => {
    signInAsInstructor({ sessions: [waitingSession], reviews: waitingReviews });
    render(<App />);
    fireEvent.click(screen.getByRole('link', { name: 'Learner access' }));
    await openInstructorTab('Review');

    fireEvent.change(await screen.findByLabelText('Feedback for the learner'), {
      target: { value: 'Half-typed note' },
    });
    await openInstructorTab('Nights');
    await openInstructorTab('Review');

    expect(screen.getByLabelText('Feedback for the learner')).toHaveValue('Half-typed note');
  });

  it('keeps instructor feedback metadata when a returned week becomes a learner draft', async () => {
    authMock.observeAccount.mockImplementationOnce((callback: (user: { uid: string; email: string }) => void) => {
      callback({ uid: 'learner-uid', email: 'maya@example.com' });
      return () => undefined;
    });
    learnerAccessMock.loadLearnerAccess.mockResolvedValueOnce({
      state: 'confirmed',
      sessions: [{ id: 'brew101-01', title: 'Manual Brew Foundations' }],
    });
    practiceMock.loadPracticeChallenge.mockResolvedValueOnce({
      status: 'in_progress',
      weeks: {
        week1: {
          focus: 'Ratio',
          coffee: 'Konga',
          recipe: '15 g : 250 g',
          tastingNote: 'Sweet and clear.',
          changeMade: 'Grind finer',
          complete: true,
          status: 'returned',
          reviewerNote: 'Compare this ratio one more time.',
          reviewedAt: 'reviewed-at',
        },
        week2: { focus: '', coffee: '', recipe: '', tastingNote: '', changeMade: '', complete: false, status: 'draft' },
        week3: { focus: '', coffee: '', recipe: '', tastingNote: '', changeMade: '', complete: false, status: 'draft' },
        week4: { focus: '', coffee: '', recipe: '', tastingNote: '', changeMade: '', complete: false, status: 'draft' },
      },
    });
    practiceMock.savePracticeWeek.mockResolvedValueOnce(undefined);

    render(<App />);
    fireEvent.click(screen.getByRole('link', { name: 'Learner access' }));

    const weekOne = await screen.findByRole('group', { name: 'Week 1 Notice the cup' });
    expect(
      within(weekOne).getByText(
        'Your instructor has sent this back for one more try. Read the feedback below, update the entry, save it, and submit it again when ready.',
      ),
    ).toBeInTheDocument();
    const feedback = within(weekOne).getByText('Instructor feedback').closest('blockquote')!;
    expect(feedback).toHaveTextContent('Compare this ratio one more time.');
    expect(
      within(weekOne).getByText(
        'Your instructor has sent this back for one more try. Read the feedback below, update the entry, save it, and submit it again when ready.',
      ),
    ).not.toHaveTextContent('Compare this ratio');
    fireEvent.click(within(weekOne).getByRole('button', { name: 'Save week' }));
    expect(
      await within(weekOne).findByText(
        'You are revising this week. Your instructor’s feedback is kept here until you submit again.',
      ),
    ).toBeInTheDocument();
    expect(within(weekOne).getByText('Instructor feedback').closest('blockquote')).toHaveTextContent(
      'Compare this ratio one more time.',
    );

    expect(practiceMock.savePracticeWeek).toHaveBeenCalledWith(
      'brew101-01',
      'learner-uid',
      'week1',
      expect.objectContaining({
        status: 'draft',
        reviewerNote: 'Compare this ratio one more time.',
        reviewedAt: 'reviewed-at',
      }),
    );
  });

  it('shows the learner-only guide for a confirmed cupping session and no Brew 101 practice record', async () => {
    authMock.observeAccount.mockImplementationOnce((callback: (user: { uid: string; email: string }) => void) => {
      callback({ uid: 'guest-uid', email: 'guest@example.com' });
      return () => undefined;
    });
    learnerAccessMock.loadLearnerAccess.mockResolvedValueOnce({
      state: 'confirmed',
      sessions: [{ id: 'cupping-01', title: 'Range Night', offeringId: 'cupping' }],
    });
    sessionGuideMock.loadSessionGuide.mockResolvedValueOnce({
      offeringId: 'cupping',
      version: 1,
      title: 'Your table guide',
      intro: 'Plain text only. <b>not bold</b>',
      facts: [{ label: 'Duration', value: '90 min' }],
      schedule: [{ when: 'Start', what: 'Arrive and settle in.' }],
      tastingCard: { title: 'Your card', prompts: [{ name: 'Rank it', help: 'One is your favourite.' }], note: '' },
      basics: [{ step: 'Smell', text: 'Lean in.' }],
      vocabulary: [{ group: 'Group', words: ['one', 'two'] }],
      vocabularyNote: 'Use your own words too.',
      sections: [],
      beforeYouCome: ['Arrive on time.'],
      footer: 'Footer line',
    });

    render(<App />);
    fireEvent.click(screen.getByRole('link', { name: 'Learner access' }));

    expect(await screen.findByRole('heading', { name: 'Your Public Cupping table.' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Your table guide' })).toBeInTheDocument();
    expect(sessionGuideMock.loadSessionGuide).toHaveBeenCalledWith('cupping-01');
    expect(screen.getByText('Plain text only. <b>not bold</b>')).toBeInTheDocument();
    expect(document.querySelector('.session-guide b')).toBeNull();
    expect(screen.getByRole('button', { name: 'Print this guide' })).toBeInTheDocument();
    expect(screen.getByRole('table')).toHaveTextContent('Arrive and settle in.');
    expect(screen.queryByRole('button', { name: 'Start my practice' })).not.toBeInTheDocument();
    expect(practiceMock.loadPracticeChallenge).not.toHaveBeenCalled();
  });

  it('shows the guide, including extra sections as text, for a confirmed Barista 101 session and no Brew 101 practice record', async () => {
    authMock.observeAccount.mockImplementationOnce((callback: (user: { uid: string; email: string }) => void) => {
      callback({ uid: 'learner-uid', email: 'maya@example.com' });
      return () => undefined;
    });
    learnerAccessMock.loadLearnerAccess.mockResolvedValueOnce({
      state: 'confirmed',
      sessions: [{ id: 'barista101-01', title: 'Espresso Foundations', offeringId: 'barista101' }],
    });
    sessionGuideMock.loadSessionGuide.mockResolvedValueOnce({
      offeringId: 'barista101',
      version: 1,
      title: 'Your Barista 101 guide',
      intro: 'Plain text only.',
      facts: [],
      schedule: [],
      tastingCard: null,
      basics: [],
      vocabulary: [],
      vocabularyNote: '',
      sections: [
        {
          title: 'Section title',
          intro: 'Section intro <i>not italic</i>',
          rows: [{ label: 'Row label', text: 'Row text' }],
        },
      ],
      beforeYouCome: [],
      footer: '',
    });

    render(<App />);
    fireEvent.click(screen.getByRole('link', { name: 'Learner access' }));

    expect(await screen.findByRole('heading', { name: 'Your Barista 101 table.' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Section title' })).toBeInTheDocument();
    expect(screen.getByText('Row label')).toBeInTheDocument();
    expect(screen.getByText('Section intro <i>not italic</i>')).toBeInTheDocument();
    expect(document.querySelector('.session-guide i')).toBeNull();
    expect(sessionGuideMock.loadSessionGuide).toHaveBeenCalledWith('barista101-01');
    expect(screen.queryByRole('button', { name: 'Start my practice' })).not.toBeInTheDocument();
    expect(practiceMock.loadPracticeChallenge).not.toHaveBeenCalled();
  });

  it('keeps the Brew 101 practice experience for Brew 101 and not-yet-labelled sessions, with no guide panel when none exists', async () => {
    authMock.observeAccount.mockImplementationOnce((callback: (user: { uid: string; email: string }) => void) => {
      callback({ uid: 'learner-uid', email: 'maya@example.com' });
      return () => undefined;
    });
    learnerAccessMock.loadLearnerAccess.mockResolvedValueOnce({
      state: 'confirmed',
      sessions: [
        { id: 'brew101-01', title: 'Manual Brew Foundations', offeringId: null },
        { id: 'brew101-02', title: 'Manual Brew Foundations', offeringId: 'brew101' },
      ],
    });

    render(<App />);
    fireEvent.click(screen.getByRole('link', { name: 'Learner access' }));

    expect(await screen.findByRole('heading', { name: 'Your Brew 101 table.' })).toBeInTheDocument();
    expect(await screen.findAllByRole('button', { name: 'Start my practice' })).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Print this guide' })).not.toBeInTheDocument();
    expect(sessionGuideMock.loadSessionGuide).toHaveBeenCalledTimes(2);
  });

  it('uses a combined heading for mixed sessions and never requests a guide for a pending account', async () => {
    authMock.observeAccount.mockImplementationOnce((callback: (user: { uid: string; email: string }) => void) => {
      callback({ uid: 'learner-uid', email: 'maya@example.com' });
      return () => undefined;
    });
    learnerAccessMock.loadLearnerAccess.mockResolvedValueOnce({
      state: 'confirmed',
      sessions: [
        { id: 'cupping-01', title: 'Range Night', offeringId: 'cupping' },
        { id: 'brew101-01', title: 'Manual Brew Foundations', offeringId: 'brew101' },
      ],
    });
    const mixed = render(<App />);
    fireEvent.click(mixed.getByRole('link', { name: 'Learner access' }));
    expect(await mixed.findByRole('heading', { name: 'Your tables.' })).toBeInTheDocument();
    expect(await mixed.findAllByRole('button', { name: 'Start my practice' })).toHaveLength(1);
    mixed.unmount();
    sessionGuideMock.loadSessionGuide.mockClear();

    authMock.observeAccount.mockImplementationOnce((callback: (user: { uid: string; email: string }) => void) => {
      callback({ uid: 'pending-uid', email: 'pending@example.com' });
      return () => undefined;
    });
    learnerAccessMock.loadLearnerAccess.mockResolvedValueOnce({ state: 'pending' });
    const pending = render(<App />);
    fireEvent.click(pending.getByRole('link', { name: 'Learner access' }));
    expect(
      await pending.findByRole('heading', { name: 'Signing in does not create learner access.' }),
    ).toBeInTheDocument();
    expect(sessionGuideMock.loadSessionGuide).not.toHaveBeenCalled();
  });
  type AssignedAccess = {
    state: 'assigned';
    sessions: unknown[];
    reviews: unknown[];
    history: unknown[];
    reviewCursor: null;
    historyCursor: null;
    reviewHasMore: boolean;
    historyHasMore: boolean;
    reviewFailed: boolean;
    historyFailed: boolean;
  };

  const assignedAccess = (options: Partial<AssignedAccess> = {}): AssignedAccess => ({
    state: 'assigned',
    sessions: [],
    reviews: [],
    history: [],
    reviewCursor: null,
    historyCursor: null,
    reviewHasMore: false,
    historyHasMore: false,
    reviewFailed: false,
    historyFailed: false,
    ...options,
  });

  const signInAsInstructor = (options: Partial<AssignedAccess> = {}) => {
    authMock.observeAccount.mockImplementationOnce(
      (callback: (user: { uid: string; email: string; displayName: string }) => void) => {
        callback({ uid: 'instructor-uid', email: 'host@example.com', displayName: 'Firdaus' });
        return () => undefined;
      },
    );
    learnerAccessMock.loadLearnerAccess.mockResolvedValueOnce({ state: 'pending' });
    instructorAccessMock.loadInstructorAccess.mockResolvedValueOnce(assignedAccess(options));
  };
  const openNight = async (title = 'Range Night') => {
    await openInstructorTab('Nights');
    const pattern = new RegExp('^(Open|Record) ' + title + '$');
    fireEvent.click(await screen.findByRole('link', { name: pattern }));
  };
  const cuppingSession = { id: 'cupping-01', title: 'Range Night', offeringId: 'cupping' };
  const secondCuppingSession = { id: 'cupping-02', title: 'Second Night', offeringId: 'cupping' };

  it('lists every assigned night with its numbers and opens one at a time', async () => {
    signInAsInstructor({ sessions: [cuppingSession, secondCuppingSession] });
    nightMock.loadNightRecord.mockImplementation((sessionId: string) =>
      Promise.resolve(
        sessionId === 'cupping-01'
          ? parseNightRecord({
              status: 'final',
              date: '2026-10-24',
              theme: 'Range Night',
              host: 'Firdaus',
              guests: 2,
              hostUid: 'instructor-uid',
              createdAt: 'stored',
              seats: { s1: { cup: 1, buy: 'yes', bought: 'yes', words: '' } },
            })
          : null,
      ),
    );

    render(<App />);
    fireEvent.click(screen.getByRole('link', { name: 'Learner access' }));
    await openInstructorTab('Nights');

    expect(await screen.findByRole('heading', { name: 'Your nights' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Range Night' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Record Second Night' })).toBeInTheDocument();
    expect(screen.getByText('No record')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: 'Open Range Night' }));
    expect(await screen.findByRole('heading', { name: 'Record a night' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/instructor/nights/cupping-01');

    fireEvent.click(screen.getByRole('button', { name: 'All nights' }));
    expect(await screen.findByRole('heading', { name: 'Your nights' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/instructor/nights');
  });

  it('opens a night from a deep link', async () => {
    signInAsInstructor({ sessions: [cuppingSession] });
    nightMock.loadNightRecord.mockResolvedValue(null);
    window.history.replaceState({}, '', '/instructor/nights/cupping-01');

    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Record a night' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'All nights' })).toBeInTheDocument();
  });

  it('tells an instructor when a night URL is not theirs', async () => {
    signInAsInstructor({ sessions: [cuppingSession] });
    window.history.replaceState({}, '', '/instructor/nights/someone-elses-night');

    render(<App />);

    expect(await screen.findByText('That night is not assigned to you.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'All nights' })).toBeInTheDocument();
  });

  it('refuses a malformed night URL instead of blanking the page', async () => {
    signInAsInstructor({ sessions: [cuppingSession] });
    window.history.replaceState({}, '', '/instructor/nights/%');

    render(<App />);

    expect(await screen.findByText('That night is not assigned to you.')).toBeInTheDocument();
  });

  it('keeps unsaved night-record edits when leaving the night is cancelled', async () => {
    signInAsInstructor({ sessions: [cuppingSession, secondCuppingSession] });
    nightMock.loadNightRecord.mockResolvedValue(null);
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);

    render(<App />);
    fireEvent.click(screen.getByRole('link', { name: 'Learner access' }));
    await openInstructorTab('Nights');
    // Both assigned cupping sessions are rows before any record exists.
    expect(await screen.findByRole('link', { name: 'Record Second Night' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Record Range Night' }));

    fireEvent.change(await screen.findByLabelText('Theme'), { target: { value: 'Unsaved theme' } });
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'All nights' }));
    expect(confirmSpy).toHaveBeenCalledWith('Discard the unsaved changes to this night record?');
    expect(screen.getByLabelText('Theme')).toHaveValue('Unsaved theme');

    confirmSpy.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'All nights' }));
    expect(await screen.findByRole('heading', { name: 'Your nights' })).toBeInTheDocument();
    confirmSpy.mockRestore();
  });

  it('keeps an unsaved night draft across a tab switch', async () => {
    signInAsInstructor({ sessions: [cuppingSession] });
    nightMock.loadNightRecord.mockResolvedValue(null);

    render(<App />);
    fireEvent.click(screen.getByRole('link', { name: 'Learner access' }));
    await openNight();
    fireEvent.change(await screen.findByLabelText('Theme'), { target: { value: 'Draft theme' } });

    await openInstructorTab('Review');
    await openInstructorTab('Nights');
    // The list returns; opening the same night brings the unsaved draft back.
    fireEvent.click(await screen.findByRole('link', { name: 'Record Range Night' }));

    expect(screen.getByLabelText('Theme')).toHaveValue('Draft theme');
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
  });

  it('shows ten nights at a time and reveals the rest on request', async () => {
    const many = Array.from({ length: 11 }, (_, index) => ({
      id: 'night-' + (index + 1),
      title: 'Night ' + (index + 1),
      offeringId: 'cupping',
    }));
    signInAsInstructor({ sessions: many });
    nightMock.loadNightRecord.mockResolvedValue(null);

    render(<App />);
    fireEvent.click(screen.getByRole('link', { name: 'Learner access' }));
    await openInstructorTab('Nights');

    expect(await screen.findByText('Showing 10 of 11 nights.')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /^Record Night/ })).toHaveLength(10);

    fireEvent.click(screen.getByRole('button', { name: 'Show more nights' }));
    expect(screen.getAllByRole('link', { name: /^Record Night/ })).toHaveLength(11);
  });

  it('says a night could not be loaded instead of calling it unrecorded', async () => {
    signInAsInstructor({ sessions: [cuppingSession] });
    nightMock.loadNightRecord.mockRejectedValueOnce(new Error('permission-denied'));

    render(<App />);
    fireEvent.click(screen.getByRole('link', { name: 'Learner access' }));
    await openInstructorTab('Nights');

    expect((await screen.findAllByText('Could not load')).length).toBeGreaterThan(0);
  });

  it('gives a cupping-only instructor the night record instead of the review queue, and saves it', async () => {
    signInAsInstructor({ sessions: [cuppingSession] });
    nightMock.loadNightRecord.mockResolvedValue(
      parseNightRecord({
        status: 'final',
        date: '2026-10-24',
        theme: 'Range Night',
        host: 'Firdaus',
        guests: 1,
        hostUid: 'instructor-uid',
        createdAt: 'stored',
      }),
    );

    render(<App />);
    fireEvent.click(screen.getByRole('link', { name: 'Learner access' }));

    // The inbox answers "what needs me now" and does not load the night form.
    expect(await screen.findByRole('heading', { name: 'What needs you now.' })).toBeInTheDocument();
    expect(screen.getByText('No weeks are waiting.')).toBeInTheDocument();
    expect(screen.getByText('1 session assigned.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Record a night' })).not.toBeInTheDocument();

    await openNight();
    expect(await screen.findByRole('heading', { name: 'Record a night' })).toBeInTheDocument();
    expect(screen.getByLabelText('Host')).toHaveValue('Firdaus');

    fireEvent.change(screen.getByLabelText('Theme'), { target: { value: 'Range Night' } });
    fireEvent.change(screen.getByLabelText('Seat 1: #1 cup'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Seat 1: would buy'), { target: { value: 'yes' } });
    fireEvent.change(screen.getByLabelText('Seat 1: bought tonight'), { target: { value: 'yes' } });
    fireEvent.change(screen.getByLabelText('Ranked 1 for cup 2'), { target: { value: '5' } });
    expect(screen.getByText('1 (100%)')).toBeInTheDocument();
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Save as final' }));

    expect(await screen.findByText('Night record saved as final. You can still edit it.')).toBeInTheDocument();
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
    expect(screen.getByText('Status: final')).toBeInTheDocument();
    expect(nightMock.saveNightRecord).toHaveBeenCalledWith(
      'cupping-01',
      'instructor-uid',
      expect.objectContaining({
        status: 'final',
        theme: 'Range Night',
        seats: expect.objectContaining({ s1: { cup: 2, buy: 'yes', bought: 'yes', words: '' } }),
        tally: { r1c2: 5 },
      }),
    );
    expect(nightMock.loadNightRecord).toHaveBeenCalledTimes(3);
  });

  it("shows another host's night record read-only instead of offering a save that the Rules refuse", async () => {
    signInAsInstructor({ sessions: [cuppingSession] });
    nightMock.loadNightRecord.mockResolvedValue(
      parseNightRecord({
        status: 'final',
        date: '2026-10-24',
        theme: 'Range Night',
        host: 'Firdaus',
        guests: 1,
        hostUid: 'another-host-uid',
        createdAt: 'stored',
      }),
    );

    render(<App />);
    fireEvent.click(screen.getByRole('link', { name: 'Learner access' }));
    await openNight();

    expect(await screen.findByRole('heading', { name: 'Record a night' })).toBeInTheDocument();
    expect(
      screen.getByText('Only the host who created this record can edit it. You can read it and download the CSV.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save draft' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save as final' })).not.toBeInTheDocument();
    expect(document.querySelector('fieldset.night-readonly')).toHaveAttribute('disabled');
    expect(screen.getByRole('button', { name: 'Download this night' })).toBeEnabled();
    expect(screen.getByLabelText('Theme')).toHaveValue('Range Night');
  });

  it('shows both the review queue and the night record to an instructor with both kinds of session', async () => {
    signInAsInstructor({
      sessions: [cuppingSession, { id: 'brew101-01', title: 'Manual Brew Foundations', offeringId: 'brew101' }],
    });

    render(<App />);
    fireEvent.click(screen.getByRole('link', { name: 'Learner access' }));

    expect(await screen.findByRole('heading', { name: 'What needs you now.' })).toBeInTheDocument();
    await openInstructorTab('Review');
    expect(await screen.findByRole('heading', { name: 'No submitted weeks are waiting.' })).toBeInTheDocument();
    await openNight();
    expect(await screen.findByRole('heading', { name: 'Record a night' })).toBeInTheDocument();
  });

  it('shows a Barista 101-only instructor no review queue and no night record', async () => {
    signInAsInstructor({
      sessions: [{ id: 'barista101-01', title: 'Espresso Foundations', offeringId: 'barista101' }],
    });

    render(<App />);
    fireEvent.click(screen.getByRole('link', { name: 'Learner access' }));

    expect(await screen.findByRole('heading', { name: 'What needs you now.' })).toBeInTheDocument();
    expect(screen.getByText('No Public Cupping sessions.')).toBeInTheDocument();
    await openInstructorTab('Review');
    expect(await screen.findByRole('heading', { name: 'No submitted weeks are waiting.' })).toBeInTheDocument();
    await openInstructorTab('Nights');
    expect(await screen.findByText('No Public Cupping sessions are assigned to you.')).toBeInTheDocument();
  });

  it('reports a failed save and keeps the form editable', async () => {
    signInAsInstructor({ sessions: [cuppingSession] });
    nightMock.saveNightRecord.mockRejectedValueOnce(new Error('permission-denied'));

    render(<App />);
    fireEvent.click(screen.getByRole('link', { name: 'Learner access' }));
    await openNight();
    await screen.findByRole('heading', { name: 'Record a night' });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    expect(await screen.findByText('We could not save this night record. Please try again.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled();
  });

  it('summarises saved nights and downloads them as a CSV', async () => {
    signInAsInstructor({ sessions: [cuppingSession] });
    nightMock.loadNightRecord.mockResolvedValue(
      parseNightRecord({
        status: 'final',
        date: '2026-10-24',
        theme: 'Range Night',
        host: 'Firdaus',
        guests: 4,
        redeemed: 2,
        flight: ['a', 'b', 'c', 'd'],
        seats: {
          s1: { cup: 2, buy: 'yes', bought: 'yes', words: 'sweet' },
          s2: { cup: 1, buy: 'yes', bought: 'no', words: '' },
        },
        hostUid: 'instructor-uid',
        createdAt: 'stored',
      }),
    );
    const createObjectURL = vi.fn(() => 'blob:csv');
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    render(<App />);
    fireEvent.click(screen.getByRole('link', { name: 'Learner access' }));
    await openInstructorTab('Nights');

    expect(await screen.findByRole('heading', { name: 'Your nights' })).toBeInTheDocument();
    expect(
      screen.getByText(
        /Across the 1 recorded night shown: 4 guests, 2 would buy, 1 bought\. Of those who said yes, 50% bought\./,
      ),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Download this page' }));

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const blob = (createObjectURL.mock.calls[0] as unknown as [Blob])[0];
    expect(blob.type).toContain('text/csv');
    expect(blob.size).toBeGreaterThan(50);
    expect(click).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:csv');
    click.mockRestore();
    nightMock.loadNightRecord.mockReset();
    nightMock.loadNightRecord.mockResolvedValue(null);
  });
  const dateItem = (overrides: Record<string, unknown> = {}) => ({
    id: 'd1',
    offeringId: 'cupping',
    title: 'Range Night',
    date: '2099-12-31',
    time: '8:00 pm',
    venue: 'Noice, after hours',
    status: 'open',
    note: '',
    ...overrides,
  });

  it('lists upcoming dates on the front page with a status and a per-date enquiry, and hides past dates', async () => {
    scheduleMock.loadPublicSchedule.mockResolvedValueOnce([
      dateItem({ id: 'past', title: 'Old Night', date: '2000-01-01' }),
      dateItem({
        id: 'later',
        title: 'Brew Foundations',
        offeringId: 'brew101',
        date: '2099-12-31',
        status: 'limited',
        note: 'Small group',
      }),
      dateItem({ id: 'soon', title: 'Range Night', date: '2099-11-07', status: 'open' }),
      dateItem({ id: 'tbc', title: 'Origins Night', date: '', time: '', venue: '', status: 'tbc' }),
    ]);

    render(<App />);

    const section = await screen.findByRole('region', { name: 'Next tables.' });
    expect(within(section).queryByText('Old Night')).not.toBeInTheDocument();
    const cards = within(section).getAllByRole('listitem');
    expect(cards.map((card) => within(card).getByRole('heading', { level: 3 }).textContent)).toEqual([
      'Range Night',
      'Brew Foundations',
      'Origins Night',
    ]);
    expect(within(cards[0]).getByText('Seats available')).toBeInTheDocument();
    expect(within(cards[0]).getByText('8:00 pm · Noice, after hours')).toBeInTheDocument();
    expect(within(cards[1]).getByText('Few seats left')).toBeInTheDocument();
    expect(within(cards[1]).getByText('Small group')).toBeInTheDocument();
    expect(within(cards[2]).getByText('Date to be confirmed')).toBeInTheDocument();
    const link = within(cards[0]).getByRole('link', { name: 'Ask about this date →' });
    expect(link).toHaveAttribute('href', expect.stringContaining('mailto:greymatter.cw@outlook.com'));
    expect(link).toHaveAttribute(
      'href',
      expect.stringContaining(encodeURIComponent('Ask about Range Night on Sat 7 Nov 2099')),
    );
    expect(within(cards[2]).getByRole('link', { name: 'Ask about this date →' })).toHaveAttribute(
      'href',
      expect.stringContaining(encodeURIComponent('Ask about Origins Night')),
    );
  });

  it('marks the entry table and states who each offer is for', () => {
    render(<App />);
    const cupping = screen.getByRole('heading', { name: 'Public Cupping' }).closest('article')!;
    const brew = screen.getByRole('heading', { name: 'Brew 101' }).closest('article')!;
    const barista = screen.getByRole('heading', { name: 'Barista 101' }).closest('article')!;

    expect(within(cupping).getByText('Start here')).toBeInTheDocument();
    expect(within(cupping).getByText('For the curious drinker. No kit, no experience needed.')).toBeInTheDocument();
    expect(within(brew).queryByText('Start here')).not.toBeInTheDocument();
    expect(within(brew).getByText('For the home brewer who wants the same cup twice.')).toBeInTheDocument();
    expect(within(barista).getByText('For anyone behind a machine, at home or on a bar.')).toBeInTheDocument();

    // The two 101s must not describe the same participant: that was the real choice failure.
    expect(within(brew).queryByText('For anyone behind a machine, at home or on a bar.')).not.toBeInTheDocument();
  });

  it('sets expectations beside the hero', () => {
    render(<App />);
    const strip = screen.getByRole('region', { name: 'What to expect' });
    expect(within(strip).getByText('Small on purpose')).toBeInTheDocument();
    expect(within(strip).getByText('A person answers')).toBeInTheDocument();
    expect(within(strip).getByText('Nothing to bring')).toBeInTheDocument();
    // Term/description pairs, not a heading structure that would skip a level.
    expect(within(strip).getAllByRole('term')).toHaveLength(3);
  });

  it('promotes the next published table into the hero with one enquiry', async () => {
    scheduleMock.loadPublicSchedule.mockResolvedValueOnce([
      dateItem({ id: 'soon', title: 'Range Night', date: '2099-11-07', status: 'limited' }),
      dateItem({ id: 'later', title: 'Brew Foundations', offeringId: 'brew101', date: '2099-12-31' }),
    ]);

    render(<App />);

    const hero = await screen.findByRole('region', { name: 'The next table' });
    expect(within(hero).getByRole('heading', { level: 2, name: 'Range Night' })).toBeInTheDocument();
    expect(within(hero).getByText('Few seats left')).toBeInTheDocument();
    expect(within(hero).getByText('BND 20, redeemable against beans · 8–12 people')).toBeInTheDocument();
    expect(within(hero).getByRole('link', { name: 'Ask about this table' })).toHaveAttribute(
      'href',
      expect.stringContaining(encodeURIComponent('Ask about Range Night on Sat 7 Nov 2099')),
    );
    expect(within(hero).getByRole('link', { name: 'All dates' })).toHaveAttribute('href', '#dates');
    // The hero carries the first table only; the rest stay in the list below it.
    expect(within(hero).queryByText('Brew Foundations')).not.toBeInTheDocument();
    // The card replaces the poster and is now the only primary action, so the duplicate
    // "Explore the sessions" button must be gone.
    expect(screen.queryByRole('figure')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Explore the sessions' })).not.toBeInTheDocument();
  });

  it('keeps the brand poster and offers the interest list when no date is published', async () => {
    scheduleMock.loadPublicSchedule.mockResolvedValueOnce([]);

    render(<App />);

    expect(await screen.findByText('No dates announced yet.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'The next table' })).not.toBeInTheDocument();
    // With no date the emotional hero keeps its poster and its session CTA.
    expect(screen.getByRole('figure', { name: /learning table/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Explore the sessions' })).toBeInTheDocument();
    const list = screen.getByRole('link', { name: 'Join the interest list' });
    expect(list).toHaveAttribute('href', expect.stringContaining('mailto:greymatter.cw@outlook.com'));
    expect(list).toHaveAttribute(
      'href',
      expect.stringContaining(encodeURIComponent('Join the Werks Sessions interest list')),
    );
  });

  it('shows a calm empty state when no dates are published or all have passed', async () => {
    scheduleMock.loadPublicSchedule.mockResolvedValueOnce([dateItem({ date: '2000-01-01' })]);
    render(<App />);
    expect(await screen.findByText(/No dates announced yet/)).toBeInTheDocument();
    expect(screen.queryByRole('listitem', { name: /Range Night/ })).not.toBeInTheDocument();
  });

  it('lets an instructor edit and publish the upcoming dates', async () => {
    signInAsInstructor();
    scheduleMock.loadPublicScheduleForEditing.mockResolvedValueOnce([dateItem({ id: 'd1', title: 'Range Night' })]);

    render(<App />);
    fireEvent.click(screen.getByRole('link', { name: 'Learner access' }));
    await openInstructorTab('Dates');

    expect(await screen.findByRole('heading', { name: 'Upcoming dates' })).toBeInTheDocument();
    fireEvent.change(await screen.findByDisplayValue('Range Night'), { target: { value: 'Origins Night' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add a date' }));
    expect(screen.getByRole('group', { name: 'Date 2' })).toBeInTheDocument();
    fireEvent.change(within(screen.getByRole('group', { name: 'Date 2' })).getByLabelText('Title'), {
      target: { value: 'Process Night' },
    });
    fireEvent.change(within(screen.getByRole('group', { name: 'Date 2' })).getByLabelText('Status'), {
      target: { value: 'full' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Publish dates' }));

    expect(await screen.findByText(/Published\. The front page shows these dates now/)).toBeInTheDocument();
    expect(scheduleMock.savePublicSchedule).toHaveBeenCalledWith([
      expect.objectContaining({ id: 'd1', title: 'Origins Night', date: '2099-12-31' }),
      expect.objectContaining({ title: 'Process Night', status: 'full', offeringId: 'cupping' }),
    ]);

    fireEvent.click(screen.getByRole('button', { name: 'Remove date 1' }));
    expect(screen.queryByDisplayValue('Origins Night')).not.toBeInTheDocument();
  });

  it('switches editing off when the published dates cannot be loaded, so they cannot be overwritten', async () => {
    signInAsInstructor();
    scheduleMock.loadPublicScheduleForEditing.mockRejectedValueOnce(new Error('offline'));

    render(<App />);
    fireEvent.click(screen.getByRole('link', { name: 'Learner access' }));
    await openInstructorTab('Dates');

    expect(await screen.findByText(/editing is switched off to protect them/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Publish dates' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Add a date' })).toBeDisabled();
  });

  it('reports a failed publish and keeps the rows', async () => {
    signInAsInstructor();
    scheduleMock.loadPublicScheduleForEditing.mockResolvedValueOnce([dateItem()]);
    scheduleMock.savePublicSchedule.mockRejectedValueOnce(new Error('permission-denied'));

    render(<App />);
    fireEvent.click(screen.getByRole('link', { name: 'Learner access' }));
    await openInstructorTab('Dates');
    await screen.findByDisplayValue('Range Night');
    fireEvent.click(screen.getByRole('button', { name: 'Publish dates' }));

    expect(await screen.findByText('We could not publish the dates. Please try again.')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Range Night')).toBeInTheDocument();
  });
});
