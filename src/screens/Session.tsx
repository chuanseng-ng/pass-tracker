import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { SessionTime, StatusStamp, sessionColor } from '../components/SessionParts';
import { HeaderLink, Note, Screen, Stamp, friendlyError } from '../components/ui';
import { balanceFor, type AttendanceStatus } from '../core/ledger';
import { CALENDAR_FEED_ID } from '../components/CalendarFeed';
import { buildPlan, groupPasses } from '../lib/calendar';
import { eventFileName, googleEventLink, shareAsText, shareMessage } from '../lib/calendarLinks';
import { buildCalendar, placeNames, type CalendarEvent } from '../lib/ical';
import { formatLongDateYear, plural } from '../lib/dates';
import { downloadFile } from '../lib/download';
import { describeSessionTime } from '../lib/timezones';
import { useGroup } from '../state/GroupContext';
import { useToast } from '../state/ToastContext';

const ANSWERS: { status: AttendanceStatus; label: string }[] = [
  { status: 'going', label: 'Going' },
  { status: 'interested', label: 'Interested' },
  { status: 'declined', label: 'Can’t go' },
];

/** One planned session: where and when, who is coming, the viewer's answer, and logging uses for it. */
export function SessionScreen() {
  const { token, data, ledger, today, viewer, mutate, memberName, gymName, outletName, gymColor, deviceZone, sessionZone, sessionPlace } =
    useGroup();
  const { id } = useParams();
  const navigate = useNavigate();
  const base = `/g/${token}`;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [shared, setShared] = useState<'copied' | 'failed' | null>(null);
  const { showToast } = useToast();

  const plan = useMemo(
    () => buildPlan({ uses: data.uses, sessions: data.sessions, attendees: data.session_attendees, today }),
    [data.uses, data.sessions, data.session_attendees, today],
  );
  const session = data.sessions.find((s) => s.id === id);
  const entry = session && plan.get(session.session_date)?.sessions.find((s) => s.session.id === session.id);

  if (!session || !entry) {
    return (
      <Screen title="Session not found" base={base} action={<HeaderLink to={`${base}/plan`}>Back</HeaderLink>}>
        <p className="muted">This session no longer exists. Someone may have cancelled it.</p>
      </Screen>
    );
  }

  const gymId = session.gym_id;
  const color = sessionColor(session, gymColor);
  const when = describeSessionTime(session, sessionZone(session), deviceZone);
  const answerOf = (memberId: string): AttendanceStatus | null =>
    entry.going.includes(memberId) ? 'going' : entry.interested.includes(memberId) ? 'interested' : entry.declined.includes(memberId) ? 'declined' : null;
  // Everyone who can still answer, and anyone who already has.
  const people = data.members.filter((m) => m.active || answerOf(m.id) !== null);
  const mine = viewer ? answerOf(viewer.id) : null;

  // Uses shown under this session: logged from it, or the day's only session at this gym.
  const uses = data.uses.filter((u) => entry.useIds.includes(u.id));
  const usesOf = (memberId: string | null) => uses.filter((u) => u.used_by_id === memberId);
  const canLog = gymId !== null && today >= session.session_date;
  const loggedOthers = entry.climbers.filter((c) => c.memberId === null || !entry.going.includes(c.memberId));
  const withPasses = [...entry.going, ...entry.interested];

  const logLink = (memberId: string) =>
    `${base}/use?` +
    new URLSearchParams({
      session: session.id,
      gym: gymId ?? '',
      ...(session.outlet_id ? { outlet: session.outlet_id } : {}),
      date: session.session_date,
      climber: memberId,
      owner: memberId,
    }).toString();

  // The session as a calendar event and as a chat message, for the viewer.
  const names = placeNames(gymId === null ? null : gymName(gymId), outletName(session.outlet_id), session.place_name);
  const zone = sessionZone(session);
  const goingNames = entry.going.map(memberName);
  const interestedNames = entry.interested.map(memberName);
  const calendarEvent: CalendarEvent = {
    id: session.id,
    ...names,
    zone,
    date: session.session_date,
    start: session.start_time,
    end: session.end_time,
    note: session.note,
    going: goingNames,
    interested: interestedNames,
    interestedOnly: mine === 'interested',
  };

  function downloadEvent() {
    downloadFile(buildCalendar([calendarEvent], { now: Date.now() }), eventFileName(calendarEvent), 'text/calendar;charset=utf-8');
  }

  async function share() {
    const message = shareMessage({
      place: names.place,
      date: session!.session_date,
      start: session!.start_time,
      end: session!.end_time,
      zone,
      going: goingNames,
      interested: interestedNames,
      note: session!.note,
      url: `${window.location.origin}${base}/plan/session/${session!.id}`,
    });
    setShared(null);
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share(message);
        return;
      } catch (e) {
        // Closing the share sheet is not a failure. Anything else falls back to copying.
        if (e instanceof DOMException && e.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(shareAsText(message));
      setShared('copied');
    } catch {
      setShared('failed');
    }
  }

  async function answer(status: AttendanceStatus) {
    if (!viewer || busy) return;
    setBusy(true);
    setError(null);
    try {
      // Tapping the current answer again takes it back.
      await mutate((api, t) => api.setAttendance(t, session!.id, viewer.id, mine === status ? null : status));
    } catch (e) {
      setError(friendlyError(e));
    }
    setBusy(false);
  }

  async function confirmCancelSession() {
    if (busy) return;
    setConfirmCancel(false);
    setBusy(true);
    try {
      await mutate((api, t) => api.deleteSession(t, session!.id));
      showToast('Session cancelled');
      navigate(`${base}/plan`);
    } catch (e) {
      setError(friendlyError(e));
      setBusy(false);
    }
  }

  const kept = uses.length > 0 ? ' Uses already logged stay in History.' : '';

  return (
    <Screen title="Session" base={base} action={<HeaderLink to={`${base}/plan`}>Back</HeaderLink>}>
      <section className={`card ${color.className}`} style={color.style} aria-label="Where and when">
        <div className="session-head">
          <span className="gym-bar gym-bar-session" aria-hidden="true" />
          <div className="row-text">
            <div className="session-title">
              {sessionPlace(session)} <StatusStamp status={entry.status} />
            </div>
            <div className="session-date">{formatLongDateYear(session.session_date)}</div>
            <SessionTime when={when} always />
          </div>
        </div>
        {session.note && <div className="session-note">“{session.note}”</div>}
      </section>

      {entry.status === 'not-logged' && (
        <Note>Nothing has been logged for this session. If people climbed, log a use for each of them below.</Note>
      )}
      {gymId === null && (
        <p className="hint">
          {entry.status === 'climbed'
            ? 'A one-time place has no passes to log, so this counts as climbed for everyone marked Going.'
            : 'A one-time place: there are no passes to log for it. Once the day has passed it counts as climbed for everyone marked Going.'}
        </p>
      )}

      <section className="card card-pad" aria-labelledby="session-who">
        <h2 id="session-who">Who is coming</h2>
        <ul className="who-list">
          {people.map((m) => {
            const status = answerOf(m.id);
            return (
              <li key={m.id} className="who-row">
                <span className={status === 'going' || status === 'interested' ? 'who-name' : 'who-name who-name-quiet'}>
                  {m.name}
                  {m.id === viewer?.id && <span className="who-you"> (you)</span>}
                </span>
                {status === 'going' && <Stamp>Going</Stamp>}
                {status === 'interested' && <Stamp outline>Interested</Stamp>}
                {status === 'declined' && <span className="sub">can’t go</span>}
                {status === null && <span className="sub">no answer yet</span>}
              </li>
            );
          })}
        </ul>
        {gymId !== null && withPasses.length > 0 && (
          <p className="sub">
            {gymName(gymId)} passes: {withPasses.map((m) => `${memberName(m)} ${balanceFor(ledger, m, gymId).remaining} left`).join(' · ')}
          </p>
        )}
      </section>

      <section className="field" aria-labelledby="session-answer">
        <h2 id="session-answer">Your answer</h2>
        {viewer ? (
          <div className="answer-grid" role="group" aria-labelledby="session-answer">
            {ANSWERS.map((a) => (
              <button
                key={a.status}
                type="button"
                className="chip chip-tile answer"
                aria-pressed={mine === a.status}
                disabled={busy}
                onClick={() => answer(a.status)}
              >
                {a.label}
              </button>
            ))}
          </div>
        ) : (
          <p className="hint">Pick your name on Home first, so the app knows whose answer this is.</p>
        )}
        {viewer && mine && <p className="hint">Tap your answer again to take it back.</p>}
      </section>

      {canLog && gymId !== null && (
        <section className="card card-pad" aria-labelledby="session-log">
          <h2 id="session-log">Log uses</h2>
          {entry.going.length === 0 && loggedOthers.length === 0 && (
            <p className="sub">Nobody is marked Going. Mark who went above, then log a use for each of them.</p>
          )}
          <ul className="who-list">
            {entry.going.map((memberId) => {
              const logged = usesOf(memberId);
              const passes = logged.reduce((sum, u) => sum + groupPasses(u), 0);
              return (
                <li key={memberId} className="who-row">
                  <span className="who-name">{memberName(memberId)}</span>
                  {logged.length > 0 ? (
                    <Link className="log-done" to={logged.length === 1 ? `${base}/use/${logged[0].id}` : `${base}/history`}>
                      {passes === 0 ? 'Visit logged' : `${plural(passes, 'pass')} logged`}
                    </Link>
                  ) : (
                    <Link className="btn btn-outline log-button" to={logLink(memberId)} aria-label={`Log use for ${memberName(memberId)}`}>
                      Log use
                    </Link>
                  )}
                </li>
              );
            })}
            {loggedOthers.map((c) => (
              <li key={c.memberId ?? 'outside'} className="who-row">
                <span className="who-name who-name-quiet">{c.memberId === null ? 'Someone outside the group' : memberName(c.memberId)}</span>
                <span className="sub">{c.passes === 0 ? 'Visit logged' : `${plural(c.passes, 'pass')} logged`}</span>
              </li>
            ))}
          </ul>
          <p className="hint">Log use opens Log a use filled in for that person and this session. Check whose pass it was, then save.</p>
        </section>
      )}

      <section className="card card-pad" aria-labelledby="session-out">
        <h2 id="session-out">Calendar and chat</h2>
        <div className="inline-actions">
          <button type="button" className="btn btn-outline" aria-expanded={choosing} aria-controls="session-calendars" onClick={() => setChoosing(!choosing)}>
            Add to my calendar
          </button>
          <button type="button" className="btn btn-outline" onClick={share}>
            Share to chat
          </button>
        </div>
        {choosing && (
          <div className="calendar-choices" id="session-calendars" role="group" aria-label="Add to my calendar">
            <button type="button" className="btn btn-plain" onClick={downloadEvent}>
              Apple Calendar or other (.ics file)
            </button>
            <a className="btn btn-plain" href={googleEventLink(calendarEvent)} target="_blank" rel="noopener noreferrer">
              Google Calendar
            </a>
            <p className="hint">
              This adds the session as it is now. Later changes do not follow; for a calendar that stays up to date, use the{' '}
              <Link to={`${base}/settings#${CALENDAR_FEED_ID}`}>calendar feed</Link>.
            </p>
          </div>
        )}
        {shared === 'copied' && <Note>Details and link copied. Paste them into your chat.</Note>}
        {shared === 'failed' && <Note tone="warning">Couldn’t share or copy from this browser. Copy the page address instead.</Note>}
        <p className="hint">Share to chat sends a link to this session. Anyone with the link can open and change the whole group.</p>
      </section>

      {error && <Note tone="warning">{error}</Note>}

      <div className="session-actions">
        <Link className="text-link" to={`${base}/plan/session/${session.id}/edit`}>
          Edit session
        </Link>
        <button type="button" className="text-link text-danger" onClick={() => setConfirmCancel(true)} disabled={busy}>
          Cancel session
        </button>
      </div>
      <ConfirmDialog
        open={confirmCancel}
        title="Cancel this session?"
        message={`Everyone’s answers are removed.${kept}`}
        confirmLabel="Cancel session"
        cancelLabel="Keep"
        busy={busy}
        onConfirm={confirmCancelSession}
        onCancel={() => setConfirmCancel(false)}
      />
    </Screen>
  );
}
