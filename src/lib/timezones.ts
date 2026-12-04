/**
 * Time zones for planned sessions.
 *
 * A session stores a date and a wall-clock time at its place ("7:00 pm in
 * Tokyo") and nothing else. This module turns that into a moment in time,
 * shows it on another zone's clock, and names zones for people.
 *
 * Pure: no React, no DOM, no storage, no dependency. Only `Intl`, which
 * carries the time zone database of the device.
 */
import type { ClockTime, ISODate } from '../core/ledger';
import { formatLongDate } from './dates';

/** The zone a group has when nothing else is known. */
export const DEFAULT_TIME_ZONE = 'Asia/Singapore';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** The same shape the database accepts: "UTC", or Area/Place with optional further parts. */
const ZONE_NAME = /^(UTC|[A-Za-z_]+(\/[A-Za-z0-9_+-]+)+)$/;

const formatters = new Map<string, Intl.DateTimeFormat>();

/** Throws a RangeError for a zone this device does not know. */
function formatterFor(zone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(zone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(zone, formatter);
  }
  return formatter;
}

/** True for an IANA zone name this device knows, such as "Asia/Tokyo" or "UTC". */
export function isTimeZone(name: unknown): name is string {
  if (typeof name !== 'string' || !ZONE_NAME.test(name)) return false;
  try {
    formatterFor(name);
    return true;
  } catch {
    return false;
  }
}

/** The zone to use: the first of the candidates that is a known zone, else the default. */
export function resolveZone(...candidates: (string | null | undefined)[]): string {
  return candidates.find((zone) => isTimeZone(zone)) ?? DEFAULT_TIME_ZONE;
}

/** This device's own zone, or the default when the device does not say or says something unusable. */
export function deviceTimeZone(): string {
  try {
    return resolveZone(new Intl.DateTimeFormat().resolvedOptions().timeZone);
  } catch {
    return DEFAULT_TIME_ZONE;
  }
}

/** What the clock in `zone` reads at `instant`, as if that reading were UTC, in milliseconds. */
function wallMs(instant: number, zone: string): number {
  const parts: Record<string, number> = {};
  for (const part of formatterFor(zone).formatToParts(new Date(instant))) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value);
  }
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour % 24, parts.minute, parts.second);
}

/** How far `zone` is ahead of UTC at `instant`, in minutes (480 for Singapore, -300 for New York in winter). */
export function offsetMinutes(instant: number, zone: string): number {
  return Math.round((wallMs(instant, zone) - Math.floor(instant / 1000) * 1000) / MINUTE);
}

function clockParts(time: ClockTime): [number, number] {
  const [h, m] = time.split(':').map(Number);
  return [h, m];
}

/** "19:00", "07:05"; also accepts the "19:00:00" a database may send. */
export function isClockTime(value: unknown): value is ClockTime {
  if (typeof value !== 'string' || !/^\d{2}:\d{2}(:\d{2})?$/.test(value)) return false;
  const [h, m] = clockParts(value);
  return h < 24 && m < 60;
}

/**
 * The moment (milliseconds since 1970 UTC) at which the clock in `zone` reads
 * `time` on `date`.
 *
 * Around a daylight-saving change a reading can happen twice or not at all:
 *   - twice (clocks go back): the first, earlier one is meant;
 *   - never (clocks go forward): the reading is taken on the old offset, which
 *     lands the same length of time after the change (01:30 on a night when
 *     01:00 jumps to 02:00 becomes 02:30).
 */
export function zonedInstant(date: ISODate, time: ClockTime, zone: string): number {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = clockParts(time);
  // The wanted reading, as if it were UTC. The real moment is within 14 hours of it.
  const wanted = Date.UTC(y, mo - 1, d, h, mi);
  const before = wanted - offsetMinutes(wanted - DAY, zone) * MINUTE;
  const after = wanted - offsetMinutes(wanted + DAY, zone) * MINUTE;
  const reads = (instant: number) => wallMs(instant, zone) === wanted;
  if (reads(before) && reads(after)) return Math.min(before, after);
  if (reads(after)) return after;
  return before;
}

/** The date and time the clock in `zone` shows at `instant`. */
export function wallClockIn(instant: number, zone: string): { date: ISODate; time: ClockTime } {
  const iso = new Date(wallMs(instant, zone)).toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}

/** "7:00 pm", "12:05 am", "12:00 pm" */
export function formatClock(time: ClockTime): string {
  const [h, m] = clockParts(time);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}

/** "7:00 pm to 9:30 pm", or just "7:00 pm" when there is no end. */
export function formatClockRange(start: ClockTime, end: ClockTime | null): string {
  return end ? `${formatClock(start)} to ${formatClock(end)}` : formatClock(start);
}

/** The place a zone is named after: "Tokyo", "New York", "Ho Chi Minh". Null for UTC and the Etc/ zones. */
export function zoneCity(zone: string): string | null {
  if (!zone.includes('/') || zone.startsWith('Etc/')) return null;
  return zone.slice(zone.lastIndexOf('/') + 1).replace(/_/g, ' ');
}

/** "Tokyo time", "Singapore time", "New York time"; a zone with no city keeps its name ("UTC"). */
export function zoneLabel(zone: string): string {
  const city = zoneCity(zone);
  return city ? `${city} time` : zone;
}

/** Offered first in a picker: where the group's gyms and trips are most likely to be. */
export const COMMON_TIME_ZONES = [
  'Asia/Singapore',
  'Asia/Kuala_Lumpur',
  'Asia/Bangkok',
  'Asia/Jakarta',
  'Asia/Ho_Chi_Minh',
  'Asia/Manila',
  'Asia/Hong_Kong',
  'Asia/Taipei',
  'Asia/Shanghai',
  'Asia/Tokyo',
  'Asia/Seoul',
  'Asia/Kolkata',
  'Australia/Sydney',
  'Pacific/Auckland',
  'Europe/London',
  'Europe/Paris',
  'America/New_York',
  'America/Los_Angeles',
  'UTC',
];

/** Every zone the device lists, or none on a device too old to list them. */
function supportedTimeZones(): string[] {
  try {
    return (Intl as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.('timeZone') ?? [];
  } catch {
    return [];
  }
}

/** Every zone to offer: the common ones first, then the rest this device knows, each once. */
export function timeZoneList(always: readonly (string | null | undefined)[] = []): string[] {
  const rest = supportedTimeZones();
  const extra = always.filter((zone): zone is string => typeof zone === 'string' && zone !== '');
  // A stored zone is always offered, even one this device does not know.
  return [...new Set([...COMMON_TIME_ZONES.filter(isTimeZone), ...extra, ...rest.filter(isTimeZone).sort()])];
}

/** "Tokyo (Asia/Tokyo)", "UTC" */
export function timeZoneOptionLabel(zone: string): string {
  const city = zoneCity(zone);
  return city ? `${city} (${zone})` : zone;
}

/** The zones as options for a drop-down. */
export function timeZoneOptions(always: readonly (string | null | undefined)[] = []): { value: string; label: string }[] {
  return timeZoneList(always).map((zone) => ({ value: zone, label: timeZoneOptionLabel(zone) }));
}

export interface SessionTimes {
  /** The time at the place: "7:00 pm to 9:30 pm". */
  local: string;
  /** The place's zone and its short name: "Tokyo time". */
  zone: string;
  zoneLabel: string;
  /** When the session starts, as a moment in time. */
  startInstant: number;
  /**
   * The same times on the viewer's clock, or null when the viewer's clock
   * reads the same as the place's at that moment (the same zone, or another
   * zone on the same offset), so there is nothing to add.
   */
  viewer: {
    zone: string;
    /** "6:00 pm to 8:30 pm" */
    text: string;
    /** The viewer's date when the session starts. */
    date: ISODate;
    /** True when that is not the session's own date. */
    dateDiffers: boolean;
  } | null;
}

/**
 * A session's times at its place and, when they differ, for a viewer in
 * `viewerZone`. A zone this device does not know is treated as the default.
 */
export function sessionTimes(
  when: { date: ISODate; start: ClockTime; end: ClockTime | null },
  placeZone: string,
  viewerZone: string,
): SessionTimes {
  const zone = resolveZone(placeZone);
  const theirs = resolveZone(viewerZone);
  const start = when.start.slice(0, 5);
  const end = when.end ? when.end.slice(0, 5) : null;
  const startInstant = zonedInstant(when.date, start, zone);
  const base = { local: formatClockRange(start, end), zone, zoneLabel: zoneLabel(zone), startInstant };
  const viewerStart = wallClockIn(startInstant, theirs);
  if (viewerStart.date === when.date && viewerStart.time === start) return { ...base, viewer: null };
  const viewerEnd = end ? wallClockIn(zonedInstant(when.date, end, zone), theirs).time : null;
  return {
    ...base,
    viewer: {
      zone: theirs,
      text: formatClockRange(viewerStart.time, viewerEnd),
      date: viewerStart.date,
      dateDiffers: viewerStart.date !== when.date,
    },
  };
}

/** What to write for when a session is, for one viewer. */
export interface SessionWhen {
  /** "7:00 pm to 9:30 pm" at the place, or "Time to be decided". */
  time: string;
  /** False for a session saved with just the day. */
  timed: boolean;
  /** "Tokyo time": the place's zone. */
  zoneLabel: string;
  /** "That is 6:00 pm for you in Singapore.", or null when there is nothing to add. */
  forYou: string | null;
}

export const TIME_TO_BE_DECIDED = 'Time to be decided';

/** A session's time for a viewer: the place's own clock first, the viewer's as well when it differs. */
export function describeSessionTime(
  session: { session_date: ISODate; start_time: ClockTime | null; end_time: ClockTime | null },
  placeZone: string,
  viewerZone: string,
): SessionWhen {
  const label = zoneLabel(resolveZone(placeZone));
  if (!session.start_time) return { time: TIME_TO_BE_DECIDED, timed: false, zoneLabel: label, forYou: null };
  const times = sessionTimes({ date: session.session_date, start: session.start_time, end: session.end_time }, placeZone, viewerZone);
  return { time: times.local, timed: true, zoneLabel: label, forYou: forYouLine(times) };
}

/**
 * "That is 6:00 pm for you in Singapore." The date is added when it is not
 * the session's: "That is 7:30 am on Sunday 20 December for you in Singapore."
 * Null when the viewer's clock reads the same as the place's.
 */
export function forYouLine(times: SessionTimes): string | null {
  if (!times.viewer) return null;
  const { text, date, dateDiffers, zone } = times.viewer;
  const city = zoneCity(zone);
  const where = city ? `for you in ${city}` : `for you (${zone})`;
  return `That is ${text}${dateDiffers ? ` on ${formatLongDate(date)}` : ''} ${where}.`;
}
