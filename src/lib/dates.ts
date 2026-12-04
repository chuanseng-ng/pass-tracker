import type { ISODate } from '../core/ledger';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Today's date on this device, as YYYY-MM-DD. */
export function todayISO(now: Date = new Date()): ISODate {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parts(date: ISODate): [number, number, number] {
  const [y, m, d] = date.split('-').map(Number);
  return [y, m, d];
}

/** "2 Feb 2027" */
export function formatDate(date: ISODate): string {
  const [y, m, d] = parts(date);
  return `${d} ${MONTHS[m - 1].slice(0, 3)} ${y}`;
}

/** "2 Feb" */
export function formatDayMonth(date: ISODate): string {
  const [, m, d] = parts(date);
  return `${d} ${MONTHS[m - 1].slice(0, 3)}`;
}

/** "February 2027" */
export function monthLabel(date: ISODate): string {
  const [y, m] = parts(date);
  return `${MONTHS[m - 1]} ${y}`;
}

/** Monday first, the way the Plan calendar lays out a week. */
export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;

function iso(y: number, m: number, d: number): ISODate {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * The day of the week of a calendar date: 0 = Monday … 6 = Sunday. Worked out
 * from the date's own numbers, so it is the same on every device.
 */
export function weekdayIndex(date: ISODate): number {
  const [y, m, d] = parts(date);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

/** How many days the month containing `date` has. */
export function daysInMonth(date: ISODate): number {
  const [y, m] = parts(date);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** The first day of the month containing `date`. */
export function monthStart(date: ISODate): ISODate {
  const [y, m] = parts(date);
  return iso(y, m, 1);
}

/** The first day of the month `months` after (or, negative, before) the month containing `date`. */
export function addMonths(date: ISODate, months: number): ISODate {
  const [y, m] = parts(date);
  const index = y * 12 + (m - 1) + months;
  return iso(Math.floor(index / 12), (((index % 12) + 12) % 12) + 1, 1);
}

export function sameMonth(a: ISODate, b: ISODate): boolean {
  return a.slice(0, 7) === b.slice(0, 7);
}

/** "Tuesday 17 November" */
export function formatLongDate(date: ISODate): string {
  const [, m, d] = parts(date);
  return `${WEEKDAYS[weekdayIndex(date)]} ${d} ${MONTHS[m - 1]}`;
}

/** "Saturday 5 December 2026" */
export function formatLongDateYear(date: ISODate): string {
  return `${formatLongDate(date)} ${parts(date)[0]}`;
}

/** "Sat 5 Dec" */
export function formatShortDay(date: ISODate): string {
  return `${WEEKDAYS[weekdayIndex(date)].slice(0, 3)} ${formatDayMonth(date)}`;
}

export function isISODate(value: string): value is ISODate {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = parts(value);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : noun.endsWith('s') ? 'es' : 's'}`;
}
