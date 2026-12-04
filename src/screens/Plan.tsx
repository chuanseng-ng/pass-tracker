import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { addDays } from '../core/ledger';
import { CALENDAR_FEED_ID } from '../components/CalendarFeed';
import { gymStyle } from '../components/PunchCard';
import { SessionTime, StatusStamp, sessionColor } from '../components/SessionParts';
import { Screen, Stamp } from '../components/ui';
import {
  EVERYONE,
  attendanceCount,
  attendanceSummary,
  buildPlan,
  dayLabel,
  dayMarks,
  defaultSelectedDay,
  dotsFor,
  lastClimbed,
  lastClimbedLabel,
  markNames,
  monthGrid,
  shiftMonth,
  upcomingSessions,
  usesClimbedBy,
  type PlanSession,
} from '../lib/calendar';
import { WEEKDAYS, formatLongDate, formatShortDay, monthLabel, monthStart, plural, sameMonth } from '../lib/dates';
import { describeSessionTime } from '../lib/timezones';
import { useGroup } from '../state/GroupContext';

const KEY_STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

/**
 * Plan: a month calendar of planned sessions (rings) and of the days people
 * climbed, taken from logged uses (dots); the chosen day's sessions and
 * climbs; what is coming up; and when each gym was last climbed.
 */
export function Plan() {
  const { token, data, today, memberName, gymName, gymColor, outletName, deviceZone, sessionZone, sessionPlace } = useGroup();
  const base = `/g/${token}`;
  const [person, setPerson] = useState(EVERYONE);
  const [month, setMonth] = useState(() => monthStart(today));
  /** The day the person chose; null = whatever the shown month opens on. */
  const [picked, setPicked] = useState<string | null>(null);
  /** The day the arrow keys last moved to, which is the one Tab lands on. */
  const [cursor, setCursor] = useState<string | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const focusNext = useRef<string | null>(null);

  const plan = useMemo(
    () => buildPlan({ uses: data.uses, sessions: data.sessions, attendees: data.session_attendees, today, memberId: person }),
    [data.uses, data.sessions, data.session_attendees, today, person],
  );
  const last = useMemo(() => lastClimbed(usesClimbedBy(data.uses, person), today), [data.uses, person, today]);
  const upcoming = useMemo(() => upcomingSessions(plan, today), [plan, today]);
  const weeks = useMemo(() => monthGrid(month), [month]);

  const selected = picked ?? defaultSelectedDay(month, today, plan.keys());
  const days = weeks.flat();
  const shown = new Set(days.map((d) => d.date));
  const firstOfMonth = days.find((d) => d.inMonth)!.date;
  // One day in the grid takes Tab; the arrow keys move between days.
  const tabStop = [cursor, selected, today].find((d) => d && shown.has(d)) ?? firstOfMonth;
  const selectedDay = selected ? plan.get(selected) : undefined;
  const selectedSessions = selectedDay?.sessions ?? [];
  const selectedClimbs = selectedDay?.climbs ?? [];

  // After the arrow keys leave the shown month, focus the day they moved to.
  useEffect(() => {
    if (!focusNext.current) return;
    grid.current?.querySelector<HTMLElement>(`[data-date="${focusNext.current}"]`)?.focus();
    focusNext.current = null;
  });

  const showMonth = (next: string) => {
    setMonth(next);
    setPicked(null);
    setCursor(null);
  };
  const pick = (date: string) => {
    setPicked(date);
    setCursor(date);
    if (!sameMonth(date, month)) setMonth(monthStart(date));
  };
  const onKeyDown = (event: KeyboardEvent, date: string) => {
    const step = KEY_STEPS[event.key];
    if (!step) return;
    event.preventDefault();
    const next = addDays(date, step);
    setCursor(next);
    focusNext.current = next;
    if (!shown.has(next)) {
      setMonth(monthStart(next));
      setPicked(null);
    }
  };

  const climberLine = (memberId: string | null, passes: number) =>
    `${memberId === null ? 'Someone outside the group' : memberName(memberId)} · ${plural(passes, 'pass')} used`;
  const whenOf = (s: PlanSession) => describeSessionTime(s.session, sessionZone(s.session), deviceZone);
  // A new session starts on the chosen day, unless that day has passed.
  const newSessionDate = selected && selected >= today ? selected : today;

  return (
    <Screen
      title="Plan"
      eyebrow={data.group.name}
      tab="plan"
      base={base}
      action={
        <Link className="header-action" to={`${base}/plan/new?date=${newSessionDate}`}>
          New session
        </Link>
      }
    >
      <div className="filters">
        <label className="visually-hidden" htmlFor="plan-person">
          Person
        </label>
        <select id="plan-person" className={`filter${person ? ' filter-on' : ''}`} value={person} onChange={(e) => setPerson(e.target.value)}>
          <option value={EVERYONE}>Everyone</option>
          {data.members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
        {!sameMonth(month, today) && (
          <button type="button" className="pill-button cal-today-button" onClick={() => showMonth(monthStart(today))}>
            Back to this month
          </button>
        )}
      </div>

      <section className="card cal" aria-labelledby="cal-title">
        <div className="cal-head">
          <button type="button" className="cal-nav" aria-label="Previous month" onClick={() => showMonth(shiftMonth(month, -1))}>
            <span aria-hidden="true">‹</span>
          </button>
          <h2 className="cal-title" id="cal-title" aria-live="polite">
            {monthLabel(month)}
          </h2>
          <button type="button" className="cal-nav" aria-label="Next month" onClick={() => showMonth(shiftMonth(month, 1))}>
            <span aria-hidden="true">›</span>
          </button>
        </div>
        <div className="cal-weekdays" aria-hidden="true">
          {WEEKDAYS.map((name) => (
            <div key={name}>{name.slice(0, 3)}</div>
          ))}
        </div>
        <div className="cal-grid" ref={grid} role="group" aria-labelledby="cal-title">
          {days.map(({ date, day, inMonth }) => {
            const marks = dayMarks(plan.get(date));
            const dots = dotsFor(marks);
            const classes = ['cal-day', !inMonth && 'cal-day-out', date === today && 'cal-day-today', date === selected && 'cal-day-selected'];
            return (
              <button
                key={date}
                type="button"
                data-date={date}
                className={classes.filter(Boolean).join(' ')}
                aria-label={dayLabel(date, markNames(marks, 'climbed', gymName), today, markNames(marks, 'planned', gymName))}
                aria-pressed={date === selected}
                aria-current={date === today ? 'date' : undefined}
                tabIndex={date === tabStop ? 0 : -1}
                onClick={() => pick(date)}
                onKeyDown={(event) => onKeyDown(event, date)}
              >
                <span className="cal-num">{day}</span>
                {marks.length > 0 && (
                  <span className="cal-dots" aria-hidden="true">
                    {dots.shown.map((mark) => {
                      const shape = mark.kind === 'climbed' ? 'cal-dot' : 'cal-ring';
                      return mark.gymId === null ? (
                        <span key={mark.key} className={`${shape} placec`} />
                      ) : (
                        <span key={mark.key} className={`${shape} gymc`} style={gymStyle(gymColor(mark.gymId))} />
                      );
                    })}
                    {dots.more > 0 && <span className="cal-more">+{dots.more}</span>}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <div className="cal-legend">
          <span className="cal-key">
            <span className="cal-dot cal-dot-key" aria-hidden="true" />
            Climbed
          </span>
          <span className="cal-key">
            <span className="cal-ring cal-ring-key" aria-hidden="true" />
            Planned
          </span>
        </div>
      </section>

      <section className="field" aria-labelledby="plan-day">
        <h2 id="plan-day">{selected ? formatLongDate(selected) : monthLabel(month)}</h2>
        {selectedSessions.length === 0 && selectedClimbs.length === 0 && (
          <p className="muted">{selected ? 'No climbing logged on this day.' : 'No climbing logged this month.'}</p>
        )}
        {selectedSessions.map((s) => {
          const color = sessionColor(s.session, gymColor);
          return (
            <Link
              key={s.session.id}
              className={`card row row-entry day-card session-card ${color.className}`}
              style={color.style}
              to={`${base}/plan/session/${s.session.id}`}
            >
              <span className="gym-bar gym-bar-tall" aria-hidden="true" />
              <span className="row-text">
                <span className="row-title">
                  {sessionPlace(s.session)} <StatusStamp status={s.status} />
                </span>
                <SessionTime when={whenOf(s)} />
                {s.climbers.map((c) => (
                  <span key={c.memberId ?? 'outside'} className="sub">
                    {climberLine(c.memberId, c.passes)}
                  </span>
                ))}
                {s.status === 'not-logged' && <span className="sub">Nothing logged yet. Open it to log who climbed.</span>}
                <span className="sub">{attendanceSummary(s, memberName)}</span>
              </span>
            </Link>
          );
        })}
        {selectedClimbs.map((climb) => (
          <Link
            key={`${climb.gymId}-${climb.outletId ?? ''}`}
            className="card row row-entry day-card gymc"
            style={gymStyle(gymColor(climb.gymId))}
            to={climb.useIds.length === 1 ? `${base}/use/${climb.useIds[0]}` : `${base}/history`}
          >
            <span className="gym-bar" aria-hidden="true" />
            <span className="row-text">
              <span className="row-title">
                {[gymName(climb.gymId), outletName(climb.outletId)].filter(Boolean).join(' · ')} <Stamp>Climbed</Stamp>
              </span>
              {climb.climbers.map((c) => (
                <span key={c.memberId ?? 'outside'} className="sub">
                  {climberLine(c.memberId, c.passes)}
                </span>
              ))}
              {climb.useIds.length > 1 && <span className="sub">{climb.useIds.length} entries · see them in History</span>}
            </span>
          </Link>
        ))}
      </section>

      {upcoming.length > 0 && (
        <section className="field" aria-labelledby="plan-next">
          <h2 id="plan-next">Next up</h2>
          <div className="card card-list">
            {upcoming.map((s) => {
              const color = sessionColor(s.session, gymColor);
              const when = whenOf(s);
              const time = when.timed ? `${when.time}${when.forYou ? ` ${when.zoneLabel}` : ''}` : 'time to be decided';
              return (
                <Link
                  key={s.session.id}
                  className={`row row-entry next-row ${color.className}`}
                  style={color.style}
                  to={`${base}/plan/session/${s.session.id}`}
                >
                  <span className="gym-bar" aria-hidden="true" />
                  <span className="row-text">
                    <span className="row-title">{sessionPlace(s.session)}</span>
                    <span className="sub">
                      {formatShortDay(s.session.session_date)} · {time} · {attendanceCount(s)}
                    </span>
                  </span>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {last.length > 0 && (
        <section className="field" aria-labelledby="plan-last">
          <h2 id="plan-last">Last climbed</h2>
          <ul className="card card-list last-list">
            {last.map((entry) => (
              <li key={`${entry.gymId}-${entry.outletId ?? ''}`} className="last-row gymc" style={gymStyle(gymColor(entry.gymId))}>
                <span className="dot" aria-hidden="true" />
                <span className="last-name">{[gymName(entry.gymId), outletName(entry.outletId)].filter(Boolean).join(' · ')}</span>
                <span className="sub">{lastClimbedLabel(entry, today)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Link className="link-row link-row-bare" to={`${base}/settings#${CALENDAR_FEED_ID}`}>
        See your sessions in your own calendar app
      </Link>
    </Screen>
  );
}
