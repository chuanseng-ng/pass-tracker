import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { feedLinks } from '../lib/calendarLinks';
import { useGroup } from '../state/GroupContext';
import { ConfirmDialog } from './ConfirmDialog';
import { Note, friendlyError } from './ui';

/** The id other screens link to: Settings scrolls here for /settings#calendar-feed. */
export const CALENDAR_FEED_ID = 'calendar-feed';

/**
 * The "Viewing as" member's personal calendar feed: links to subscribe to it
 * in a calendar app, to copy its address, and to replace it.
 *
 * The address ends in the member's feed key, which is separate from the group
 * link and only reads that member's planned sessions.
 */
export function CalendarFeed() {
  const { api, token, viewer } = useGroup();
  const location = useLocation();
  const viewerId = viewer?.id ?? null;
  const section = useRef<HTMLDivElement>(null);
  // The key is remembered together with whose it is, so one member's is never shown for another.
  const [loaded, setLoaded] = useState<{ memberId: string; key: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [message, setMessage] = useState<'copied' | 'copy-failed' | 'reset' | null>(null);

  useEffect(() => {
    if (!viewerId) return;
    let cancelled = false;
    api.getFeedKey(token, viewerId).then(
      (key) => {
        if (cancelled) return;
        setLoaded({ memberId: viewerId, key });
        setError(null);
      },
      (e: unknown) => {
        if (!cancelled) setError(friendlyError(e));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [api, token, viewerId]);

  // Arriving from the Plan tab's link: bring this section into view.
  useEffect(() => {
    if (location.hash === `#${CALENDAR_FEED_ID}`) section.current?.scrollIntoView?.({ block: 'start' });
  }, [location.hash]);

  const key = loaded && loaded.memberId === viewerId ? loaded.key : null;
  const links = key ? feedLinks(window.location.origin, key) : null;

  async function copy() {
    if (!links) return;
    try {
      await navigator.clipboard.writeText(links.https);
      setMessage('copied');
    } catch {
      setMessage('copy-failed');
    }
  }

  async function confirmResetLink() {
    if (!viewerId || busy) return;
    setConfirmReset(false);
    setBusy(true);
    setError(null);
    try {
      const fresh = await api.resetFeedKey(token, viewerId);
      setLoaded({ memberId: viewerId, key: fresh });
      setMessage('reset');
    } catch (e) {
      setError(friendlyError(e));
    }
    setBusy(false);
  }

  return (
    <div className="card-pad" id={CALENDAR_FEED_ID} ref={section} role="group" aria-labelledby="calendar-feed-title">
      <div className="row-title" id="calendar-feed-title">
        Calendar feed
      </div>
      {!viewer ? (
        <div className="sub">Pick your name on Home first. The feed is personal: it holds your own planned sessions.</div>
      ) : (
        <>
          <div className="sub">
            Subscribe once to show the planned sessions {viewer.name} is marked Going or Interested for in your own calendar app.
          </div>
          {links ? (
            <>
              <a className="btn btn-outline" href={links.webcal}>
                Subscribe in Apple Calendar or Outlook
              </a>
              <a className="btn btn-outline" href={links.google} target="_blank" rel="noopener noreferrer">
                Subscribe in Google Calendar
              </a>
              <label className="visually-hidden" htmlFor="calendar-feed-link">
                Calendar feed link
              </label>
              <input id="calendar-feed-link" className="input" readOnly value={links.https} onFocus={(e) => e.target.select()} />
              <div className="inline-actions">
                <button type="button" className="btn btn-plain" onClick={copy}>
                  Copy link
                </button>
                <button type="button" className="btn btn-plain text-danger" onClick={() => setConfirmReset(true)} disabled={busy}>
                  Reset link
                </button>
              </div>
              {message === 'copied' && <Note>Calendar link copied.</Note>}
              {message === 'copy-failed' && <Note tone="warning">Couldn’t copy automatically. Select the link above and copy it.</Note>}
              {message === 'reset' && <Note>New link made. The old one no longer works: subscribe again with this one.</Note>}
              <details className="disclosure">
                <summary>Sync timing &amp; privacy</summary>
                <p className="sub">
                  It is one-way: nothing you change in the calendar comes back here. Calendar apps look for changes on their own schedule,
                  so a new session can take a while to appear. Google Calendar can take several hours.
                </p>
                <p className="sub">
                  Anyone who has this link can see {viewer.name}’s planned sessions, and nothing else. It cannot open or change the group.
                </p>
              </details>
              {import.meta.env.DEV && (
                <div className="sub">
                  Development mode: the links are real, but nothing answers at this address. See “Trying the calendar feed locally” in{' '}
                  <code>docs/ARCHITECTURE.md</code>.
                </div>
              )}
            </>
          ) : (
            !error && (
              <div className="sub" role="status">
                Getting your calendar link…
              </div>
            )
          )}
          {error && <Note tone="warning">{error}</Note>}
        </>
      )}
      <ConfirmDialog
        open={confirmReset}
        title="Reset your calendar link?"
        message="Calendars already subscribed to the old link stop updating. You will need to subscribe again with the new link."
        confirmLabel="Reset link"
        cancelLabel="Keep"
        busy={busy}
        onConfirm={confirmResetLink}
        onCancel={() => setConfirmReset(false)}
      />
    </div>
  );
}
