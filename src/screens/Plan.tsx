import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { addDays } from '../core/ledger';
import { gymStyle } from '../components/PunchCard';
import { Screen, Stamp } from '../components/ui';
import {
  EVERYONE,
  climbsByDay,
  dayLabel,
  defaultSelectedDay,
  dotsFor,
  gymsClimbed,
  lastClimbed,
  lastClimbedLabel,
  monthGrid,
  shiftMonth,
  usesClimbedBy,
} from '../lib/calendar';
import { WEEKDAYS, formatLongDate, monthLabel, monthStart, plural, sameMonth } from '../lib/dates';
import { useGroup } from '../state/GroupContext';

const KEY_STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

/**
 * Plan: a month calendar of the days people climbed, taken from logged uses.
 * It shows the past only for now; planning sessions comes in a later stage.
 */
export function Plan() {
  const { token, data, today, memberName, gymName, gymColor, outletName } = useGroup();
  const base = `/g/${token}`;
  const [person, setPerson] = useState(EVERYONE);
  const [month, setMonth] = useState(() => monthStart(today));
  /** The day the person chose; null = whatever the shown month opens on. */
  const [picked, setPicked] = useState<string | null>(null);
  /** The day the arrow keys last moved to, which is the one Tab lands on. */
  const [cursor, setCursor] = useState<string | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const focusNext = useRef<string | null>(null);

  const uses = useMemo(() => usesClimbedBy(data.uses, person), [data.uses, person]);
  const climbs = useMemo(() => climbsByDay(uses), [uses]);
  const last = useMemo(() => lastClimbed(uses, today), [uses, today]);
  const weeks = useMemo(() => monthGrid(month), [month]);

  const selected = picked ?? defaultSelectedDay(month, today, climbs.keys());
  const days = weeks.flat();
  const shown = new Set(days.map((d) => d.date));
  const firstOfMonth = days.find((d) => d.inMonth)!.date;
  // One day in the grid takes Tab; the arrow keys move between days.
  const tabStop = [cursor, selected, today].find((d) => d && shown.has(d)) ?? firstOfMonth;
  const selectedClimbs = selected ? (climbs.get(selected) ?? []) : [];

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

  return (
    <Screen title="Plan" eyebrow={data.group.name} tab="plan" base={base}>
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
            const gyms = gymsClimbed(climbs.get(date));
            const dots = dotsFor(gyms);
            const classes = ['cal-day', !inMonth && 'cal-day-out', date === today && 'cal-day-today', date === selected && 'cal-day-selected'];
            return (
              <button
                key={date}
                type="button"
                data-date={date}
                className={classes.filter(Boolean).join(' ')}
                aria-label={dayLabel(date, gyms.map(gymName), today)}
                aria-pressed={date === selected}
                aria-current={date === today ? 'date' : undefined}
                tabIndex={date === tabStop ? 0 : -1}
                onClick={() => pick(date)}
                onKeyDown={(event) => onKeyDown(event, date)}
              >
                <span className="cal-num">{day}</span>
                {gyms.length > 0 && (
                  <span className="cal-dots" aria-hidden="true">
                    {dots.shown.map((gymId) => (
                      <span key={gymId} className="cal-dot gymc" style={gymStyle(gymColor(gymId))} />
                    ))}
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
        </div>
      </section>

      <section className="field" aria-labelledby="plan-day">
        <h2 id="plan-day">{selected ? formatLongDate(selected) : monthLabel(month)}</h2>
        {selectedClimbs.length === 0 && (
          <p className="muted">{selected ? 'No climbing logged on this day.' : 'No climbing logged this month.'}</p>
        )}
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

      {last.length > 0 && (
        <section className="field" aria-labelledby="plan-last">
          <h2 id="plan-last">Last climbed</h2>
          <ul className="card card-list last-list">
            {last.map((entry) => (
              <li key={entry.gymId} className="last-row gymc" style={gymStyle(gymColor(entry.gymId))}>
                <span className="dot" aria-hidden="true" />
                <span className="last-name">{gymName(entry.gymId)}</span>
                <span className="sub">{lastClimbedLabel(entry, today)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Screen>
  );
}
