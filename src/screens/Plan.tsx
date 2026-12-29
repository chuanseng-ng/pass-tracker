import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { addDays } from '../core/ledger';
import { CALENDAR_FEED_ID } from '../components/CalendarFeed';
import { gymStyle } from '../components/PunchCard';
import { SessionTime, StatusStamp, sessionColor } from '../components/SessionParts';
import { Chevron, Screen, Stamp } from '../components/ui';
import {
  attendanceCount,
  attendanceSummary,
  buildPlan,
  columnName,
  dayLabel,
  dayMarks,
  defaultSelectedDay,
  dotsFor,
  lastClimbedLabel,
  markNames,
  monthGrid,
  shiftMonth,
  upcomingSessions,
  visitGrid,
  visitLabel,
  type PlanSession,
} from '../lib/calendar';
import { WEEKDAYS, formatLongDate, formatShortDay, monthLabel, monthStart, plural, sameMonth } from '../lib/dates';
import { describeSessionTime } from '../lib/timezones';
import { useGroup } from '../state/GroupContext';

const KEY_STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

/**
 * Plan: a month calendar of planned sessions (rings) and of the days people
 * climbed, taken from logged uses (dots); the chosen day's sessions and
 * climbs; what is coming up; and a grid of how often each person has climbed
 * at each gym and outlet. The People chips at the top narrow all of it.
 */
export function Plan() {
  const { token, data, today, memberName, gymName, gymColor, outletName, deviceZone, sessionZone, sessionPlace } = useGroup();
  const base = `/g/${token}`;
  /** The people switched off. Everyone is on until tapped; not kept between visits. */
  const [off, setOff] = useState<ReadonlySet<string>>(() => new Set());
  const [month, setMonth] = useState(() => monthStart(today));
  /** The day the person chose; null = whatever the shown month opens on. */
  const [picked, setPicked] = useState<string | null>(null);
  /** The day the arrow keys last moved to, which is the one Tab lands on. */
  const [cursor, setCursor] = useState<string | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const focusNext = useRef<string | null>(null);

  // A chip per active member and per former member who climbed or answered a
  // session. Plan is about the group's own members: climbing by someone
  // outside the group has no chip and is not shown here.
  const people = useMemo(() => {
    const seen = new Set<string | null>([...data.uses.map((u) => u.used_by_id), ...data.session_attendees.map((a) => a.member_id)]);
    return data.members.filter((m) => m.active || seen.has(m.id)).map((m) => ({ key: m.id, name: m.name }));
  }, [data.members, data.uses, data.session_attendees]);
  const on = useMemo(() => people.filter((p) => !off.has(p.key)), [people, off]);
  const everyone = on.length === people.length;

  const plan = useMemo(
    () =>
      buildPlan({
        uses: data.uses,
        sessions: data.sessions,
        attendees: data.session_attendees,
        today,
        // Everyone on is no filter at all, so a session nobody has answered still shows.
        selected: everyone ? undefined : new Set(on.map((p) => p.key)),
        membersOnly: true,
      }),
    [data.uses, data.sessions, data.session_attendees, today, everyone, on],
  );
  // Only members have a column, so someone outside the group never sets a place's latest day.
  const columns = on;
  const visits = useMemo(() => visitGrid(data.uses, columns.map((p) => p.key), today), [data.uses, columns, today]);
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
  const selectedSessionIds = new Set(selectedSessions.map((s) => s.session.id));
  const nextUp = upcoming.filter((s) => !selectedSessionIds.has(s.session.id));

  // After the arrow keys leave the shown month, focus the day they moved to.
  useEffect(() => {
    if (!focusNext.current) return;
    grid.current?.querySelector<HTMLElement>(`[data-date="${focusNext.current}"]`)?.focus();
    focusNext.current = null;
  }, [month, cursor]);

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

  const toggle = (key: string) =>
    setOff((was) => {
      const next = new Set(was);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const climberLine =(memberId: string | null, passes: number) =>
    `${memberId === null ? 'Someone outside the group' : memberName(memberId)} · ${passes === 0 ? 'outside pass' : `${plural(passes, 'pass')} used`}`;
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
        <div className="people" role="group" aria-labelledby="plan-people">
          <span className="label" id="plan-people">
            People
          </span>
          <div className="choice">
            {people.map((p) => (
              <button key={p.key} type="button" className="chip people-chip" aria-pressed={!off.has(p.key)} onClick={() => toggle(p.key)}>
                {p.name}
              </button>
            ))}
            {!everyone && (
              <button type="button" className="people-all" onClick={() => setOff(new Set())}>
                All
              </button>
            )}
          </div>
          {on.length === 0 && (
            <p className="hint" role="status">
              Pick at least one person.
            </p>
          )}
        </div>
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
              <Chevron />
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
            <Chevron />
          </Link>
        ))}
      </section>

      {nextUp.length > 0 && (
        <section className="field" aria-labelledby="plan-next">
          <h2 id="plan-next">Next up</h2>
          <div className="card card-list">
            {nextUp.map((s) => {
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
                  <Chevron />
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {visits.length > 0 && (
        <section className="field" aria-labelledby="plan-last">
          <h2 id="plan-last">Last climbed</h2>
          {/* Focusable so the keyboard can scroll it sideways when the columns do not fit. */}
          <div className="card visits-scroll" role="group" aria-labelledby="plan-last" tabIndex={0}>
            <table className="visits" aria-labelledby="plan-last" aria-describedby="plan-last-hint">
              <thead>
                <tr>
                  <th scope="col" className="visits-place">
                    Place
                  </th>
                  {columns.map((p) => (
                    <th key={p.key} scope="col" title={p.name}>
                      <span aria-hidden="true">{columnName(p.name)}</span>
                      <span className="visually-hidden">{p.name}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visits.map((row) => (
                  <tr key={`${row.gymId}-${row.outletId ?? ''}`}>
                    <th scope="row" className="visits-place gymc" style={gymStyle(gymColor(row.gymId))}>
                      <span className="visits-place-in">
                        <span className="dot" aria-hidden="true" />
                        <span className="visits-place-text">
                          <PlaceName gym={gymName(row.gymId)} outlet={outletName(row.outletId)} />
                          <span className="sub">{lastClimbedLabel(row, today)}</span>
                        </span>
                      </span>
                    </th>
                    {row.cells.map((cell, index) => (
                      <td key={cell.climber} className={cell.there ? 'visits-there' : undefined} title={visitLabel(columns[index].name, cell.there, row.date, today)}>
                        {cell.there && <span aria-hidden="true">✓</span>}
                        <span className="visually-hidden">{cell.there ? 'climbed' : 'not there'}</span>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="hint" id="plan-last-hint">
            A tick marks who climbed on each place’s latest day.
          </p>
        </section>
      )}

      <Link className="link-row link-row-bare" to={`${base}/settings#${CALENDAR_FEED_ID}`}>
        See your sessions in your own calendar app
      </Link>
    </Screen>
  );
}

/**
 * "Gym · Outlet" for the grid's narrow first column. The dot is tied to the
 * outlet's first word, so the name can wrap anywhere else but never leaves
 * the dot on a line of its own. The text reads the same as a plain join.
 */
function PlaceName({ gym, outlet }: { gym: string; outlet: string | null }) {
  if (!outlet) return <span className="visits-name">{gym}</span>;
  const space = outlet.indexOf(' ');
  const first = space === -1 ? outlet : outlet.slice(0, space);
  const rest = space === -1 ? '' : outlet.slice(space);
  return (
    <span className="visits-name">
      {gym} <span className="visits-outlet">· {first}</span>
      {rest}
    </span>
  );
}
