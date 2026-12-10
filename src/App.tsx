import { Component, Suspense, lazy, useEffect, useRef, useState, type ReactNode } from 'react';
import { offerings } from './data/demo';
import { sessionsEmail } from './lib/contact';
import { navigate, usePathname } from './lib/router';
import { loadPublicSchedule } from './lib/schedule';
import {
  formatScheduleDate,
  scheduleDateParts,
  scheduleStatusLabels,
  upcomingItems,
  type ScheduleItem,
} from './lib/schedule-model';
import type { OfferingKind } from './types';

const LearnerAccess = lazy(() => import('./access/LearnerAccess'));

function interestEmailHref(offering: OfferingKind): string {
  const course = offerings.find((item) => item.id === offering)!;
  const subject = `Ask about ${course.title}`;
  const body = `Hello Werks Sessions,\n\nI would like to ask about ${course.title}.\n\nName:\nPreferred contact:\nWhat I would like to know:\n\nThank you.`;
  return `mailto:${sessionsEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function scheduleEnquiryHref(item: ScheduleItem): string {
  const when = formatScheduleDate(item.date);
  const subject = `Ask about ${item.title}${when ? ` on ${when}` : ''}`;
  const body = `Hello Werks Sessions,

I would like to ask about ${item.title}${when ? ` on ${when}` : ''}.

Name:
Preferred contact:
What I would like to know:

Thank you.`;
  return `mailto:${sessionsEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/**
 * The interest list is an email, not a waiting list with a stored place: nothing is held,
 * no account is created, and the address is only used to announce the next table.
 */
function interestListHref(): string {
  const subject = 'Join the Werks Sessions interest list';
  const body = `Hello Werks Sessions,

Please write to me when the next table is announced.

Name:
Preferred contact:
Which table I am curious about:

Thank you.`;
  return `mailto:${sessionsEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function App() {
  const path = usePathname();
  const isHome = path === '/';
  const isAccess = path === '/access';
  const [schedule, setSchedule] = useState<ScheduleItem[] | undefined>(undefined);
  // Reloaded whenever the public page is shown again, so dates an instructor has just
  // published are visible without a browser reload.
  useEffect(() => {
    if (!isHome) return undefined;
    let cancelled = false;
    loadPublicSchedule().then((items) => {
      if (!cancelled) setSchedule(items);
    });
    return () => {
      cancelled = true;
    };
  }, [isHome]);
  const [interestOffering, setInterestOffering] = useState<OfferingKind>('cupping');
  const course = offerings.find((item) => item.id === interestOffering)!;
  const [menuOpen, setMenuOpen] = useState(false);
  const headerRef = useRef<HTMLElement | null>(null);
  const menuToggleRef = useRef<HTMLButtonElement | null>(null);

  // The small-screen menu is a disclosure: Escape and a press outside the header close it,
  // and no focus trap is needed because it never covers the page.
  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // The panel is hidden as it closes, so focus must come back to its control
      // rather than being dropped on the body.
      const focusIsInMenu = headerRef.current?.contains(document.activeElement) ?? false;
      setMenuOpen(false);
      if (focusIsInMenu) menuToggleRef.current?.focus();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!headerRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [menuOpen]);

  // A route change, including the browser back button, closes the menu.
  useEffect(() => {
    setMenuOpen(false);
  }, [path]);

  const scrollToHomeSection = (sectionId: string) => {
    setMenuOpen(false);
    navigate('/');
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    window.setTimeout(
      () =>
        document
          .getElementById(sectionId)
          ?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' }),
      0,
    );
  };

  const upcoming = schedule === undefined ? undefined : upcomingItems(schedule);
  const nextTable = upcoming?.[0];

  return (
    <div className="app-shell">
      <header className="site-header" ref={headerRef}>
        <a
          className="wordmark"
          href="/"
          aria-label="Werks Sessions home"
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
            event.preventDefault();
            setMenuOpen(false);
            navigate('/');
          }}
        >
          <img src="/grey-matter-design-system/assets/logo-lockup.png" alt="" />
        </a>
        <nav className={menuOpen ? 'primary-nav open' : 'primary-nav'} id="primary-nav" aria-label="Primary navigation">
          <a
            className={isHome ? 'active' : ''}
            href="/"
            aria-current={isHome ? 'page' : undefined}
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
              event.preventDefault();
              setMenuOpen(false);
              navigate('/');
            }}
          >
            Sessions
          </a>
          <button onClick={() => scrollToHomeSection('about')}>About</button>
          <a
            className={isAccess ? 'active' : ''}
            href="/access"
            aria-current={isAccess ? 'page' : undefined}
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
              event.preventDefault();
              setMenuOpen(false);
              navigate('/access');
            }}
          >
            Learner access
          </a>
        </nav>
        <button
          className="nav-toggle"
          ref={menuToggleRef}
          type="button"
          aria-expanded={menuOpen}
          aria-controls="primary-nav"
          aria-label={menuOpen ? 'Close menu' : 'Open menu'}
          onClick={() => setMenuOpen((open) => !open)}
        >
          <span className="nav-toggle-bar" aria-hidden="true" />
          <span className="nav-toggle-bar" aria-hidden="true" />
        </button>
      </header>

      {isHome && (
        <Home
          nextTable={nextTable}
          onAbout={() => scrollToHomeSection('about')}
          onInterest={(offering) => {
            setInterestOffering(offering);
            document.getElementById('interest')?.scrollIntoView({ behavior: 'smooth' });
          }}
        />
      )}
      {!isHome && (
        <AccessBoundary>
          <Suspense fallback={<AccessLoading />}>
            <LearnerAccess />
          </Suspense>
        </AccessBoundary>
      )}

      {isHome && <UpcomingDates items={upcoming} />}

      {isHome && (
        <section id="interest" className="interest-section" aria-labelledby="interest-heading">
          <div>
            <p className="eyebrow">Start here</p>
            <h2 id="interest-heading">Ask about the next table.</h2>
            <p>
              Choose a session and send us a short email. We will reply personally to discuss the right table, a
              possible date, and the next step.
            </p>
            <ol className="enquiry-steps">
              <li>
                <div>
                  <strong>We read it.</strong>
                  <p>Your email reaches the person who runs that table.</p>
                </div>
              </li>
              <li>
                <div>
                  <strong>We confirm the details.</strong>
                  <p>Date, price, and whether there is a seat — in plain words.</p>
                </div>
              </li>
              <li>
                <div>
                  <strong>Then you decide.</strong>
                  <p>We tell you how to pay and confirm the place in writing. Nothing is held before that.</p>
                </div>
              </li>
            </ol>
            <p className="enquiry-note">Run by Grey Matter Coffee Werks in Brunei. Tables are small on purpose.</p>
          </div>
          <div className="interest-form">
            <label>
              Choose a session
              <select
                value={interestOffering}
                onChange={(event) => setInterestOffering(event.target.value as OfferingKind)}
              >
                {offerings.map((offering) => (
                  <option key={offering.id} value={offering.id}>
                    {offering.title}
                  </option>
                ))}
              </select>
            </label>
            <p>Tell us what you would like to know, and we will help you find the right table.</p>
            <a className="button primary" href={interestEmailHref(interestOffering)}>
              Ask about {course.title}
            </a>
            <p className="form-success">This opens your email app. It does not create an account or reserve a place.</p>
          </div>
        </section>
      )}

      <footer>
        <span>Grey Matter Coffee Werks</span>
        <span>Built for practice, not performance.</span>
      </footer>
    </div>
  );
}

function UpcomingDates({ items }: { items: ScheduleItem[] | undefined }) {
  if (items === undefined) {
    return null;
  }
  return (
    <section id="dates" className="dates-section" aria-labelledby="dates-heading">
      <div className="section-heading">
        <div>
          <p className="section-marker">Coming up</p>
          <h2 id="dates-heading">Next tables.</h2>
        </div>
        <p>Dates are a guide until we confirm by email. Ask and we will tell you first.</p>
      </div>
      {items.length === 0 ? (
        <div className="dates-empty">
          <p className="dates-empty-lead">No dates announced yet.</p>
          <p>Tables are set by hand and published here. Nothing is open to book before a date appears.</p>
          <p>
            Ask to be told first and we will write to you when the next table is ready. Asking holds nothing — no
            account, no payment, no reservation.
          </p>
          <a className="button secondary" href={interestListHref()}>
            Join the interest list
          </a>
        </div>
      ) : (
        <ol className="dates-list">
          {items.map((item) => {
            const parts = scheduleDateParts(item.date);
            const offering = offerings.find((entry) => entry.id === item.offeringId);
            const details = [item.time, item.venue].filter(Boolean).join(' · ');
            return (
              <li className="date-card" key={item.id}>
                <div
                  className="date-card-when"
                  aria-label={parts ? formatScheduleDate(item.date) : 'Date to be confirmed'}
                >
                  {parts ? (
                    <>
                      <span>{parts.weekday}</span>
                      <strong>{parts.day}</strong>
                      <span>{parts.month}</span>
                    </>
                  ) : (
                    <strong className="date-card-tbc">TBC</strong>
                  )}
                </div>
                <div className="date-card-main">
                  <p className="eyebrow">{offering?.title ?? 'Werks Sessions'}</p>
                  <h3>{item.title}</h3>
                  {details && <p className="date-card-details">{details}</p>}
                  {item.note && <p className="date-card-note">{item.note}</p>}
                </div>
                <div className="date-card-side">
                  <span className={`date-status date-status-${item.status}`}>{scheduleStatusLabels[item.status]}</span>
                  <a className="text-button" href={scheduleEnquiryHref(item)}>
                    Ask about this date →
                  </a>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

/**
 * The hero's conversion element when a date is published: one table, its status, its
 * details, and a single enquiry. It replaces the brand poster only while dates exist.
 */
function NextTableCard({ item }: { item: ScheduleItem }) {
  const parts = scheduleDateParts(item.date);
  const offering = offerings.find((entry) => entry.id === item.offeringId);
  const details = [item.time, item.venue].filter(Boolean).join(' · ');
  const facts = [offering?.price, offering?.capacity].filter(Boolean).join(' · ');
  return (
    <section className="hero-next" aria-label="The next table">
      <div className="hero-next-top">
        <p className="eyebrow">The next table</p>
        <span className={`date-status date-status-${item.status}`}>{scheduleStatusLabels[item.status]}</span>
      </div>
      <div className="hero-next-body">
        <time className="hero-next-when" dateTime={item.date || undefined}>
          <strong>{parts ? parts.day : 'TBC'}</strong>
          <span>{parts ? `${parts.weekday} · ${parts.month}` : 'Date to be confirmed'}</span>
        </time>
        <div className="hero-next-main">
          <h2 className="hero-next-title">{item.title}</h2>
          {offering && <p className="eyebrow">{offering.title}</p>}
          {details && <p className="hero-next-meta">{details}</p>}
          {facts && <p className="hero-next-meta">{facts}</p>}
        </div>
      </div>
      {item.note && <p className="hero-next-note">{item.note}</p>}
      <div className="hero-next-actions">
        <a className="button primary" href={scheduleEnquiryHref(item)}>
          Ask about this table
        </a>
        <a className="hero-link" href="#dates">
          All dates
        </a>
      </div>
      <p className="hero-next-fine">Opens your email app. Nothing is held until we confirm in writing.</p>
    </section>
  );
}

function HeroPoster() {
  return (
    <figure className="hero-visual" aria-label="Grey Matter Coffee Werks learning table">
      <img className="hero-botanical" src="/grey-matter-design-system/assets/botanical-linework-cream.png" alt="" />
      <div className="hero-visual-copy">
        <img src="/grey-matter-design-system/assets/logo-mark-white.png" alt="" />
        <p>
          Small tables.
          <br />
          Real tools.
          <br />
          Room to notice.
        </p>
      </div>
      <figcaption>“Preference is real and it’s yours.”</figcaption>
    </figure>
  );
}

function Home({
  nextTable,
  onInterest,
  onAbout,
}: {
  nextTable?: ScheduleItem;
  onInterest: (offering: OfferingKind) => void;
  onAbout: () => void;
}) {
  return (
    <main>
      <section className="hero">
        <div className="hero-content">
          <p className="hero-kicker">
            Werks Sessions <span>Brunei</span>
          </p>
          <h1>
            Make room
            <br />
            for the <em>cup.</em>
          </h1>
          <p className="hero-copy">
            Hands-on coffee sessions for people who want to taste more closely, make one useful change, and understand
            what the cup is telling them.
          </p>
          <div className="hero-actions">
            {!nextTable && (
              <button className="button primary" onClick={() => onInterest('cupping')}>
                Explore the sessions
              </button>
            )}
            <button className="hero-link" onClick={onAbout}>
              How Werks Sessions works
            </button>
          </div>
        </div>
        {nextTable ? <NextTableCard item={nextTable} /> : <HeroPoster />}
      </section>
      <section className="trust-strip" aria-label="What to expect">
        <dl className="trust-grid">
          <div>
            <dt>Small on purpose</dt>
            <dd>
              Two to twelve people, depending on the table. Everyone tastes every cup; nobody watches from the back.
            </dd>
          </div>
          <div>
            <dt>A person answers</dt>
            <dd>Your email is read and answered by a person, not an automated form.</dd>
          </div>
          <div>
            <dt>Nothing to bring</dt>
            <dd>Beans, kit and notes stay with us. Come as you are, curious or sceptical.</dd>
          </div>
        </dl>
      </section>
      <section id="about" className="about" aria-labelledby="about-heading">
        <div className="about-statement">
          <p className="section-marker">About Werks Sessions</p>
          <h2 id="about-heading">Small coffee sessions that make the next cup easier to understand.</h2>
        </div>
        <div className="about-detail">
          <img src="/grey-matter-design-system/assets/logo-mark.png" alt="" />
          <p>
            Werks Sessions is Grey Matter Coffee Werks’ hands-on learning table. In small groups, you taste coffees side
            by side, compare what changed, and make one deliberate adjustment at a time.
          </p>
          <p>Start with what you like. From there, we make the cup easier to read—and the next cup easier to make.</p>
        </div>
      </section>
      <section className="principles">
        <p className="section-marker">The method</p>
        <div>
          <article>
            <b>01</b>
            <h2>Taste a difference</h2>
            <p>Before theory, before the right answer, there is a cup in front of you.</p>
          </article>
          <article>
            <b>02</b>
            <h2>Name what happened</h2>
            <p>Use useful language, including the words already familiar in the room.</p>
          </article>
          <article>
            <b>03</b>
            <h2>Change one thing</h2>
            <p>Practice a deliberate adjustment, then taste the result.</p>
          </article>
        </div>
      </section>
      <section className="offerings" aria-labelledby="sessions-heading">
        <div className="section-heading">
          <div>
            <p className="section-marker">Current sessions</p>
            <h2 id="sessions-heading">Choose a place to begin.</h2>
          </div>
          <p>Each card says who it is built for. If you are new to this, start with a tasting table.</p>
        </div>
        <div className="offering-grid">
          {offerings.map((offering) => (
            <article
              className={offering.entryPoint ? 'offering-card offering-entry' : 'offering-card'}
              key={offering.id}
            >
              <div className="offering-top">
                <p className="eyebrow">{offering.eyebrow}</p>
                {offering.entryPoint && <span className="offering-entry-badge">Start here</span>}
              </div>
              <h3>{offering.title}</h3>
              <p className="offering-audience">{offering.audience}</p>
              <p>{offering.description}</p>
              <dl>
                <div>
                  <dt>Format</dt>
                  <dd>{offering.format}</dd>
                </div>
                <div>
                  <dt>Investment</dt>
                  <dd>{offering.price}</dd>
                </div>
                <div>
                  <dt>Table</dt>
                  <dd>{offering.capacity}</dd>
                </div>
              </dl>
              <ul>
                {offering.outcomes.map((outcome) => (
                  <li key={outcome}>{outcome}</li>
                ))}
              </ul>
              {offering.teaser && (
                <details className="offering-teaser">
                  <summary>{offering.teaser.summary}</summary>
                  <p>{offering.teaser.lead}</p>
                  <ol>
                    {offering.teaser.beats.map((beat) => (
                      <li key={beat}>{beat}</li>
                    ))}
                  </ol>
                  <p className="offering-teaser-note">{offering.teaser.note}</p>
                </details>
              )}
              <button className="text-button" onClick={() => onInterest(offering.id)}>
                Ask about {offering.title} →
              </button>
            </article>
          ))}
        </div>
      </section>
    </main>
  );
}

/**
 * Shown while the signed-in app is fetched. It is the only part of that experience in the public bundle.
 */
function AccessLoading() {
  return (
    <main className="dashboard auth-page" role="status">
      <header className="dashboard-header">
        <p className="eyebrow">Werks Sessions</p>
        <h1>Opening learner access.</h1>
        <p>Checking whether this browser is already signed in.</p>
      </header>
    </main>
  );
}

/**
 * Keeps a failed chunk download from unmounting the whole page. The public shell is
 * already rendered and must survive an offline or stale-asset failure.
 */
class AccessBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <main className="dashboard auth-page" role="alert">
          <header className="dashboard-header">
            <p className="eyebrow">Werks Sessions</p>
            <h1>We could not open learner access.</h1>
            <p>Check your connection, then reload the page.</p>
          </header>
          <button className="button secondary" type="button" onClick={() => window.location.reload()}>
            Reload
          </button>
        </main>
      );
    }
    return this.props.children;
  }
}

export default App;
