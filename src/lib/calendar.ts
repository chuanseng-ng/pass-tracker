/**
 * The Plan calendar: which days people climbed, worked out from logged uses.
 *
 * A "climb" is any logged use on a date (`uses.used_on`), by a member or by
 * someone outside the group. Purchases do not count. Nothing here is stored.
 *
 * Dates are the app's plain YYYY-MM-DD strings from start to finish and are
 * never turned into a moment in time, so a use dated 2026-11-17 is on
 * 17 November for every viewer, whatever their time zone.
 *
 * Pure: no React, no DOM, no storage.
 */
import { addDays, daysBetween, type ISODate, type Use } from '../core/ledger';
import { addMonths, daysInMonth, formatDate, formatDayMonth, formatLongDate, monthStart, plural, sameMonth, weekdayIndex } from './dates';

/** The fields of a use the calendar reads. */
export type CalendarUse = Pick<Use, 'id' | 'gym_id' | 'outlet_id' | 'used_by_id' | 'used_on' | 'pass_count' | 'created_at'>;

/** "Everyone" in the member filter. */
export const EVERYONE = '';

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

/** Who climbed, and with how many passes. `memberId` null = someone outside the group. */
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
 * The uses the member filter leaves: those where that member is the one who
 * climbed. Whose pass it was does not matter. EVERYONE keeps them all,
 * including uses by someone outside the group.
 */
export function usesClimbedBy<T extends Pick<CalendarUse, 'used_by_id'>>(uses: readonly T[], memberId: string): T[] {
  return memberId === EVERYONE ? [...uses] : uses.filter((u) => u.used_by_id === memberId);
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
    if (climber) climber.passes += use.pass_count;
    else climb.climbers.push({ memberId: use.used_by_id, passes: use.pass_count });
    climb.passes += use.pass_count;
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
export function dotsFor(gymIds: readonly string[], max: number = MAX_DOTS): { shown: string[]; more: number } {
  if (gymIds.length <= max) return { shown: [...gymIds], more: 0 };
  const shown = gymIds.slice(0, Math.max(1, max - 1));
  return { shown, more: gymIds.length - shown.length };
}

/**
 * The accessible name of a day: "Tuesday 17 November, climbed at BM and
 * Climba". `gymNames` are the gyms climbed that day, already named.
 */
export function dayLabel(date: ISODate, gymNames: readonly string[], today: ISODate): string {
  const when = formatLongDate(date) + (date === today ? ', today' : '');
  if (gymNames.length === 0) return `${when}, no climbing logged`;
  const places = gymNames.length === 1 ? gymNames[0] : `${gymNames.slice(0, -1).join(', ')} and ${gymNames.at(-1)}`;
  return `${when}, climbed at ${places}`;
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
  date: ISODate;
  /** Whole days before today; 0 = today. */
  daysAgo: number;
}

/**
 * Per gym, the latest day it was climbed, most recent first. Gyms never
 * climbed are absent. A use dated after today has not happened yet, so it is
 * not counted. Gyms climbed on the same day keep the order they were logged.
 */
export function lastClimbed(uses: readonly CalendarUse[], today: ISODate): LastClimb[] {
  const latest = new Map<string, ISODate>();
  for (const use of inLoggedOrder(uses)) {
    if (use.used_on > today) continue;
    const seen = latest.get(use.gym_id);
    if (seen === undefined || use.used_on > seen) latest.set(use.gym_id, use.used_on);
  }
  return [...latest]
    .map(([gymId, date]) => ({ gymId, date, daysAgo: daysBetween(date, today) }))
    .sort((a, b) => a.daysAgo - b.daysAgo);
}

/** "today", "yesterday", "16 days ago" */
export function agoLabel(daysAgo: number): string {
  if (daysAgo <= 0) return 'today';
  if (daysAgo === 1) return 'yesterday';
  return `${plural(daysAgo, 'day')} ago`;
}

/** "17 Nov · 16 days ago"; the year is added when it is not this year. */
export function lastClimbedLabel(last: LastClimb, today: ISODate): string {
  const date = last.date.slice(0, 4) === today.slice(0, 4) ? formatDayMonth(last.date) : formatDate(last.date);
  return `${date} · ${agoLabel(last.daysAgo)}`;
}

/** The month before or after, as its first day. */
export function shiftMonth(month: ISODate, by: number): ISODate {
  return addMonths(month, by);
}
