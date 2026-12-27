/**
 * The Plan calendar: which days people climbed, worked out from logged uses,
 * and which days have a planned session.
 *
 * A "climb" is any logged use on a date (`uses.used_on`), by a member or by
 * someone outside the group. Purchases do not count. A planned session sits
 * on its own date (`sessions.session_date`), the date at its place. Nothing
 * here is stored.
 *
 * Dates are the app's plain YYYY-MM-DD strings from start to finish and are
 * never turned into a moment in time, so a use dated 2026-11-17 is on
 * 17 November for every viewer, whatever their time zone. (Showing a
 * session's clock time to a viewer elsewhere is src/lib/timezones.ts.)
 *
 * Pure: no React, no DOM, no storage.
 */
import { addDays, daysBetween, type AttendanceStatus, type ISODate, type Session, type SessionAttendee, type Use } from '../core/ledger';
import { addMonths, daysInMonth, formatDate, formatDayMonth, formatLongDate, monthStart, plural, sameMonth, weekdayIndex } from './dates';
import { joinList } from './format';

/** The fields of a use the calendar reads. */
export type CalendarUse = Pick<Use, 'id' | 'gym_id' | 'outlet_id' | 'used_by_id' | 'used_on' | 'pass_count' | 'created_at'> &
  Pick<Use, 'session_id'> &
  Partial<Pick<Use, 'owner_id'>>;

/**
 * The group passes a use took: none for a visit on a pass from outside the
 * group (`owner_id` null), which is still a day climbed.
 */
export function groupPasses(use: Pick<CalendarUse, 'owner_id' | 'pass_count'>): number {
  return use.owner_id === null ? 0 : use.pass_count;
}

/**
 * "Someone outside the group" in a selection of climbers, next to the member
 * ids. Never a member id: those are never empty.
 */
export const OUTSIDE = '';

/** A use's climber as it appears in a selection: the member id, or OUTSIDE. */
export function climberKey(memberId: string | null): string {
  return memberId ?? OUTSIDE;
}

export interface CalendarDay {
  date: ISODate;
  /** Day of the month, 1 to 31. */
  day: number;
  /** False for the days of the neighbouring months that fill the first and last week. */
  inMonth: boolean;
}

/**
 * The weeks to draw for the month containing `month`: whole weeks, Monday
 * first, as few as cover the month (four to six).
 */
export function monthGrid(month: ISODate): CalendarDay[][] {
  const first = monthStart(month);
  const lead = weekdayIndex(first);
  const cells = Math.ceil((lead + daysInMonth(first)) / 7) * 7;
  const weeks: CalendarDay[][] = [];
  for (let i = 0; i < cells; i++) {
    const date = addDays(first, i - lead);
    if (i % 7 === 0) weeks.push([]);
    weeks.at(-1)!.push({ date, day: Number(date.slice(8)), inMonth: sameMonth(date, first) });
  }
  return weeks;
}

/**
 * Who climbed, and with how many of the group's passes (0 = only on a pass
 * from outside the group). `memberId` null = someone outside the group.
 */
export interface Climber {
  memberId: string | null;
  passes: number;
}

/** Everything logged at one gym and outlet on one day. */
export interface DayClimb {
  date: ISODate;
  gymId: string;
  outletId: string | null;
  /** In the order they were first logged; one entry per person. */
  climbers: Climber[];
  /** Passes used in total. */
  passes: number;
  /** The uses behind this, in the order they were logged. */
  useIds: string[];
}

/** Oldest entry first. Entries logged at the same instant keep the order they arrived in. */
function inLoggedOrder<T extends Pick<CalendarUse, 'created_at'>>(uses: readonly T[]): T[] {
  return [...uses].sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0));
}

/**
 * The uses the people filter leaves: those whose climber is selected (member
 * ids, and OUTSIDE for someone outside the group). Whose pass it was does not
 * matter. No selection at all means everyone, and keeps every use.
 */
export function usesClimbedBy<T extends Pick<CalendarUse, 'used_by_id'>>(uses: readonly T[], selected?: ReadonlySet<string>): T[] {
  return selected === undefined ? [...uses] : uses.filter((u) => selected.has(climberKey(u.used_by_id)));
}

/** Uses grouped by day, then by gym and outlet. Days with no use are absent. */
export function climbsByDay(uses: readonly CalendarUse[]): Map<ISODate, DayClimb[]> {
  const days = new Map<ISODate, DayClimb[]>();
  for (const use of inLoggedOrder(uses)) {
    let climbs = days.get(use.used_on);
    if (!climbs) days.set(use.used_on, (climbs = []));
    let climb = climbs.find((c) => c.gymId === use.gym_id && c.outletId === use.outlet_id);
    if (!climb) {
      climb = { date: use.used_on, gymId: use.gym_id, outletId: use.outlet_id, climbers: [], passes: 0, useIds: [] };
      climbs.push(climb);
    }
    const climber = climb.climbers.find((c) => c.memberId === use.used_by_id);
    if (climber) climber.passes += groupPasses(use);
    else climb.climbers.push({ memberId: use.used_by_id, passes: groupPasses(use) });
    climb.passes += groupPasses(use);
    climb.useIds.push(use.id);
  }
  return days;
}

/** The gyms climbed on a day, each once, in the order they were first logged. */
export function gymsClimbed(climbs: readonly DayClimb[] | undefined): string[] {
  return [...new Set((climbs ?? []).map((c) => c.gymId))];
}

/** Most dots that fit under a day number in a seven-column grid on a phone. */
export const MAX_DOTS = 3;

/**
 * Which gyms get a dot under a day. All of them when they fit; otherwise the
 * first few, with one place given up to the "+N" that counts the rest.
 */
export function dotsFor<T = string>(gymIds: readonly T[], max: number = MAX_DOTS): { shown: T[]; more: number } {
  if (gymIds.length <= max) return { shown: [...gymIds], more: 0 };
  const shown = gymIds.slice(0, Math.max(1, max - 1));
  return { shown, more: gymIds.length - shown.length };
}

/**
 * The accessible name of a day: "Tuesday 17 November, climbed at BM and
 * Climba", "Saturday 5 December, planned at BFF", or both. `gymNames` are the
 * gyms (and one-time places) climbed that day and `plannedNames` those of the
 * sessions still only planned, already named.
 */
export function dayLabel(date: ISODate, gymNames: readonly string[], today: ISODate, plannedNames: readonly string[] = []): string {
  const when = formatLongDate(date) + (date === today ? ', today' : '');
  const planned = plannedNames.length > 0 ? `, planned at ${joinList(plannedNames)}` : '';
  if (gymNames.length === 0) return planned ? when + planned : `${when}, no climbing logged`;
  return `${when}, climbed at ${joinList(gymNames)}${planned}`;
}

/**
 * The day to show when a month opens: today when the month contains it,
 * otherwise the latest day in that month someone climbed, otherwise none.
 */
export function defaultSelectedDay(month: ISODate, today: ISODate, climbedDays: Iterable<ISODate>): ISODate | null {
  if (sameMonth(month, today)) return today;
  let latest: ISODate | null = null;
  for (const day of climbedDays) {
    if (sameMonth(day, month) && (latest === null || day > latest)) latest = day;
  }
  return latest;
}

export interface LastClimb {
  gymId: string;
  /** The outlet climbed at, or null when the use named none. */
  outletId: string | null;
  date: ISODate;
  /** Whole days before today; 0 = today. */
  daysAgo: number;
}

/**
 * Per gym and outlet, the latest day it was climbed, most recent first, so
 * each row can say exactly where ("BM · Bugis"), not just which gym. Uses
 * that name no outlet form their own row for the gym. Places never climbed
 * are absent. A use dated after today has not happened yet, so it is not
 * counted. Places climbed on the same day keep the order they were logged.
 */
export function lastClimbed(uses: readonly CalendarUse[], today: ISODate): LastClimb[] {
  const latest = new Map<string, { gymId: string; outletId: string | null; date: ISODate }>();
  for (const use of inLoggedOrder(uses)) {
    if (use.used_on > today) continue;
    const key = `${use.gym_id}\u0000${use.outlet_id ?? ''}`;
    const seen = latest.get(key);
    if (seen === undefined) latest.set(key, { gymId: use.gym_id, outletId: use.outlet_id, date: use.used_on });
    else if (use.used_on > seen.date) seen.date = use.used_on;
  }
  return [...latest.values()]
    .map(({ gymId, outletId, date }) => ({ gymId, outletId, date, daysAgo: daysBetween(date, today) }))
    .sort((a, b) => a.daysAgo - b.daysAgo);
}

/** "today", "yesterday", "16 days ago" */
export function agoLabel(daysAgo: number): string {
  if (daysAgo <= 0) return 'today';
  if (daysAgo === 1) return 'yesterday';
  return `${plural(daysAgo, 'day')} ago`;
}

/** "17 Nov"; the year is added when it is not this year. */
function shortDate(date: ISODate, today: ISODate): string {
  return date.slice(0, 4) === today.slice(0, 4) ? formatDayMonth(date) : formatDate(date);
}

/** "17 Nov · 16 days ago"; the year is added when it is not this year. */
export function lastClimbedLabel(last: LastClimb, today: ISODate): string {
  return `${shortDate(last.date, today)} · ${agoLabel(last.daysAgo)}`;
}

/** Whether one person was at a place's latest climb. */
export interface VisitCell {
  /** A member id, or OUTSIDE. */
  climber: string;
  /** True when this person climbed there on the row's date. */
  there: boolean;
}

/** A row of the "Last climbed" grid: a place, and which selected climbers were at its latest climb. */
export interface PlaceVisits extends LastClimb {
  /** One per selected climber, in the order they were given. */
  cells: VisitCell[];
}

/**
 * Who was at each place's latest climb: a row per gym and outlet that any of
 * `climbers` (member ids, and OUTSIDE) has climbed at, and for each climber
 * whether they climbed there on the row's date.
 *
 * Rows, their date and their order are `lastClimbed` of the selected
 * climbers' uses: the latest day any of them climbed there, latest first,
 * uses with no outlet as a row of their own, and uses dated after today left
 * out. So every row has at least one climber who was there. Earlier climbs
 * at the place, and climbers who are not selected, count for nothing.
 */
export function visitGrid(uses: readonly CalendarUse[], climbers: readonly string[], today: ISODate): PlaceVisits[] {
  const kept = usesClimbedBy(uses, new Set(climbers)).filter((u) => u.used_on <= today);
  const key = (gymId: string, outletId: string | null, day: ISODate, climber: string) => [gymId, outletId ?? '', day, climber].join('\u0000');
  /** Every place, day and climber that has a use. */
  const climbed = new Set(kept.map((use) => key(use.gym_id, use.outlet_id, use.used_on, climberKey(use.used_by_id))));
  return lastClimbed(kept, today).map((row) => ({
    ...row,
    cells: climbers.map((climber): VisitCell => ({ climber, there: climbed.has(key(row.gymId, row.outletId, row.date, climber)) })),
  }));
}

/** What a cell of the grid says in full: "PW: climbed 17 Nov", "PW: not there 17 Nov". */
export function visitLabel(name: string, there: boolean, date: ISODate, today: ISODate): string {
  return `${name}: ${there ? 'climbed' : 'not there'} ${shortDate(date, today)}`;
}

/** Longest name a column of the grid is headed with before it is shortened. */
export const MAX_COLUMN_NAME = 8;

/**
 * A name short enough to head a narrow column: the name itself when it fits,
 * otherwise its first word, cut with "…" when that is still too long.
 */
export function columnName(name: string, max: number = MAX_COLUMN_NAME): string {
  const full = name.trim();
  if (full.length <= max) return full;
  const first = full.split(/\s+/)[0];
  return first.length <= max ? first : `${first.slice(0, max - 1)}…`;
}

/** The month before or after, as its first day. */
export function shiftMonth(month: ISODate, by: number): ISODate {
  return addMonths(month, by);
}

// ------------------------------------------------------- planned sessions

/**
 * Where a session stands:
 *   planned     nothing logged, and its day has not passed;
 *   climbed     at a gym: at least one use is shown under it. At a one-time
 *               place, which can never have uses: its day has passed and
 *               someone was marked Going;
 *   not-logged  at a gym, its day has passed and no use is shown under it.
 */
export type SessionStatus = 'planned' | 'climbed' | 'not-logged';

/** A session with its answers and the uses shown under it. */
export interface PlanSession {
  session: Session;
  status: SessionStatus;
  /** Member ids by answer, in the order they answered. */
  going: string[];
  interested: string[];
  declined: string[];
  /**
   * Who climbed, from the uses shown under the session (after the people
   * filter), one entry per person in the order first logged. Empty for a
   * one-time place.
   */
  climbers: Climber[];
  /** The uses behind `climbers`, in the order they were logged. */
  useIds: string[];
}

/** One day of the Plan: its sessions, then what was climbed outside any session. */
export interface PlanDay {
  date: ISODate;
  /** By start time, with "time to be decided" last. */
  sessions: PlanSession[];
  climbs: DayClimb[];
}

/**
 * Which session each use is shown under. A use belongs to
 *   - the session it was logged from, when it is on that session's day;
 *   - otherwise the session on its day at its gym, when there is exactly one.
 * Any other use is absent from the result and stays a climb of its own. With
 * two sessions at one gym on one day, only linked uses can be told apart.
 */
export function sessionOfUses(
  uses: readonly Pick<CalendarUse, 'id' | 'gym_id' | 'used_on' | 'session_id'>[],
  sessions: readonly Pick<Session, 'id' | 'gym_id' | 'session_date'>[],
): Map<string, string> {
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const byGymDate = new Map<string, Pick<Session, 'id' | 'gym_id' | 'session_date'>[]>();
  for (const s of sessions) {
    if (s.gym_id === null) continue;
    const k = `${s.gym_id}\u0000${s.session_date}`;
    const list = byGymDate.get(k);
    if (list) list.push(s);
    else byGymDate.set(k, [s]);
  }
  const assigned = new Map<string, string>();
  for (const use of uses) {
    const linked = use.session_id ? byId.get(use.session_id) : undefined;
    if (linked && linked.gym_id === use.gym_id && linked.session_date === use.used_on) {
      assigned.set(use.id, linked.id);
      continue;
    }
    const sameDay = byGymDate.get(`${use.gym_id}\u0000${use.used_on}`);
    if (sameDay?.length === 1) assigned.set(use.id, sameDay[0].id);
  }
  return assigned;
}

function membersWho(attendees: readonly SessionAttendee[], sessionId: string, status: AttendanceStatus): string[] {
  return attendees.filter((a) => a.session_id === sessionId && a.status === status).map((a) => a.member_id);
}

/** Within a day: by start time, "time to be decided" last, then in the order planned. */
function bySessionTime(a: PlanSession, b: PlanSession): number {
  const [x, y] = [a.session, b.session];
  if (x.start_time !== y.start_time) {
    if (x.start_time === null) return 1;
    if (y.start_time === null) return -1;
    return x.start_time < y.start_time ? -1 : 1;
  }
  return x.created_at < y.created_at ? -1 : x.created_at > y.created_at ? 1 : 0;
}

/**
 * Every day that has a session or a climb, with uses folded into the session
 * they belong to (see `sessionOfUses`).
 *
 * The people filter (`selected`: member ids, and OUTSIDE) keeps the sessions
 * any selected member is Going or Interested for, or a selected climber
 * climbed at, and the climbs where a selected climber was the one climbing;
 * cards list only the selected climbers. A session's status always comes from
 * everyone's uses, so filtering never turns a climbed session into "not
 * logged".
 *
 * `membersOnly` leaves out climbing by someone outside the group: it is on no
 * card and makes no day of its own, though it still counts for a session's
 * status.
 */
export function buildPlan(input: {
  uses: readonly CalendarUse[];
  sessions: readonly Session[];
  attendees: readonly SessionAttendee[];
  today: ISODate;
  /** The climbers to keep; leave out for everyone. */
  selected?: ReadonlySet<string>;
  /** True to show only the group's own members' climbing. */
  membersOnly?: boolean;
}): Map<ISODate, PlanDay> {
  const { uses, sessions, attendees, today, selected, membersOnly } = input;
  const visible = (list: readonly CalendarUse[]) => usesClimbedBy(membersOnly ? list.filter((u) => u.used_by_id !== null) : list, selected);
  const assigned = sessionOfUses(uses, sessions);
  const ordered = inLoggedOrder(uses);
  const days = new Map<ISODate, PlanDay>();
  const dayOf = (date: ISODate): PlanDay => {
    let day = days.get(date);
    if (!day) days.set(date, (day = { date, sessions: [], climbs: [] }));
    return day;
  };

  for (const session of sessions) {
    const own = ordered.filter((u) => assigned.get(u.id) === session.id);
    const going = membersWho(attendees, session.id, 'going');
    const interested = membersWho(attendees, session.id, 'interested');
    const past = session.session_date < today;
    const status: SessionStatus =
      session.gym_id === null
        ? past && going.length > 0
          ? 'climbed'
          : 'planned'
        : own.length > 0
          ? 'climbed'
          : past
            ? 'not-logged'
            : 'planned';
    const shown = visible(own);
    if (selected && shown.length === 0 && ![...going, ...interested].some((id) => selected.has(id))) continue;
    const climbers: Climber[] = [];
    for (const use of shown) {
      const climber = climbers.find((c) => c.memberId === use.used_by_id);
      if (climber) climber.passes += groupPasses(use);
      else climbers.push({ memberId: use.used_by_id, passes: groupPasses(use) });
    }
    dayOf(session.session_date).sessions.push({
      session,
      status,
      going,
      interested,
      declined: membersWho(attendees, session.id, 'declined'),
      climbers,
      useIds: shown.map((u) => u.id),
    });
  }

  const loose = visible(uses.filter((u) => !assigned.has(u.id)));
  for (const [date, climbs] of climbsByDay(loose)) dayOf(date).climbs = climbs;
  for (const day of days.values()) day.sessions.sort(bySessionTime);
  return days;
}

/** One dot (climbed) or ring (planned) under a day. `gymId` null = a one-time place, drawn grey. */
export interface DayMark {
  kind: 'climbed' | 'planned';
  gymId: string | null;
  /** The one-time place's name; null for a gym. */
  placeName: string | null;
  /** Unique within the day. */
  key: string;
}

/**
 * The names behind a day's marks of one kind, each once, for the day's
 * accessible name. `gymName` turns a gym id into its name.
 */
export function markNames(marks: readonly DayMark[], kind: DayMark['kind'], gymName: (gymId: string) => string): string[] {
  const names = marks.filter((m) => m.kind === kind).map((m) => (m.gymId === null ? (m.placeName ?? 'somewhere else') : gymName(m.gymId)));
  return [...new Set(names)];
}

/**
 * The marks under a day: a solid dot per gym climbed (and per one-time place
 * that counts as climbed), then a ring per session still only planned,
 * including a past one with nothing logged.
 */
export function dayMarks(day: PlanDay | undefined): DayMark[] {
  if (!day) return [];
  const marks: DayMark[] = [];
  const climbedGyms = new Set<string>();
  const climbedAt = (gymId: string) => {
    if (climbedGyms.has(gymId)) return;
    climbedGyms.add(gymId);
    marks.push({ kind: 'climbed', gymId, placeName: null, key: `c-${gymId}` });
  };
  for (const s of day.sessions) {
    if (s.status !== 'climbed') continue;
    if (s.session.gym_id === null) marks.push({ kind: 'climbed', gymId: null, placeName: s.session.place_name, key: `c-${s.session.id}` });
    else climbedAt(s.session.gym_id);
  }
  for (const gymId of gymsClimbed(day.climbs)) climbedAt(gymId);
  for (const s of day.sessions) {
    if (s.status === 'climbed') continue;
    marks.push({ kind: 'planned', gymId: s.session.gym_id, placeName: s.session.place_name, key: `p-${s.session.id}` });
  }
  return marks;
}

/**
 * Sessions from today onward that have not been climbed yet, soonest first,
 * at most `limit`.
 */
export function upcomingSessions(plan: ReadonlyMap<ISODate, PlanDay>, today: ISODate, limit: number = 5): PlanSession[] {
  return [...plan.values()]
    .filter((day) => day.date >= today)
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .flatMap((day) => day.sessions.filter((s) => s.status === 'planned'))
    .slice(0, limit);
}

/** "Going: Ana, Ben · Interested: Cho", or "Nobody has answered yet". `name` turns a member id into a name. */
export function attendanceSummary(session: Pick<PlanSession, 'going' | 'interested'>, name: (memberId: string) => string): string {
  const parts = [
    session.going.length > 0 && `Going: ${session.going.map(name).join(', ')}`,
    session.interested.length > 0 && `Interested: ${session.interested.map(name).join(', ')}`,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : 'Nobody has answered yet';
}

/** "2 going", "2 going · 1 interested", "no answers yet" */
export function attendanceCount(session: Pick<PlanSession, 'going' | 'interested'>): string {
  const parts = [
    session.going.length > 0 && `${session.going.length} going`,
    session.interested.length > 0 && `${session.interested.length} interested`,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : 'no answers yet';
}
