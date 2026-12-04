/**
 * iCalendar (RFC 5545) text for planned sessions: one event to add to a
 * calendar, or a member's whole feed for a calendar app to subscribe to.
 *
 * Pure: no React, no DOM, no storage. It runs in the browser (the "Add to my
 * calendar" file) and in the Cloudflare Worker (the feed, worker/index.ts).
 *
 * How times are written:
 *   - a session with a start time is a moment in time, written in UTC
 *     ("DTSTART:20261212T110000Z"). It is worked out from the wall-clock time
 *     at the session's place and that place's zone, so every calendar app
 *     shows it correctly and no VTIMEZONE block is needed;
 *   - a session with no end time lasts DEFAULT_DURATION_MINUTES;
 *   - a session saved with just the day is an all-day event on that date.
 */
import type { ClockTime, ISODate } from '../core/ledger';
import { resolveZone, zonedInstant } from './timezones';

/** How long a session with a start but no end is shown as lasting. */
export const DEFAULT_DURATION_MINUTES = 120;

/** How often a calendar app is asked to look at the feed again. Apps decide for themselves in the end. */
export const REFRESH_INTERVAL = 'PT1H';

const PRODID = '-//pass-tracker//Planned sessions//EN';
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** One session, with everything already looked up, ready to become an event. */
export interface CalendarEvent {
  /** The session's id: the event keeps the same UID for as long as the session exists. */
  id: string;
  /** What the event is called: "Boulder Hall · East", or a one-time place's name. */
  place: string;
  /** Where it is, for the calendar's location line: "Boulder Hall, East". */
  location: string;
  /** The IANA zone the date and times are in. One this device does not know is treated as the default. */
  zone: string;
  date: ISODate;
  /** "HH:MM" at the place; null = just the day. */
  start: ClockTime | null;
  end: ClockTime | null;
  note: string | null;
  /** Names of the members marked Going and Interested. */
  going: string[];
  interested: string[];
  /** True when the calendar's owner is only Interested: the title says so. */
  interestedOnly: boolean;
}

/** When an event is, in the two forms a calendar wants. */
export type EventSpan =
  | { allDay: true; start: ISODate; /** The day after: an all-day end is exclusive. */ end: ISODate }
  | { allDay: false; start: number; end: number };

/** The day after a YYYY-MM-DD date. */
function nextDay(date: ISODate): ISODate {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + DAY).toISOString().slice(0, 10);
}

/** The moments (or the day) an event covers. */
export function eventSpan(event: Pick<CalendarEvent, 'zone' | 'date' | 'start' | 'end'>): EventSpan {
  if (!event.start) return { allDay: true, start: event.date, end: nextDay(event.date) };
  const zone = resolveZone(event.zone);
  const start = zonedInstant(event.date, event.start.slice(0, 5), zone);
  const end = event.end ? zonedInstant(event.date, event.end.slice(0, 5), zone) : start + DEFAULT_DURATION_MINUTES * MINUTE;
  // An end that is not after the start (possible only across a clock change) falls back to the usual length.
  return { allDay: false, start, end: end > start ? end : start + DEFAULT_DURATION_MINUTES * MINUTE };
}

/** "20261212T110000Z" */
export function utcStamp(instant: number): string {
  return new Date(instant).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

/** "20261212" */
export function dateStamp(date: ISODate): string {
  return date.replace(/-/g, '');
}

/** "Boulder Hall · East", or "Boulder Hall · East (interested)". */
export function eventTitle(event: Pick<CalendarEvent, 'place' | 'interestedOnly'>): string {
  return event.interestedOnly ? `${event.place} (interested)` : event.place;
}

/** The note, a line for a time still to be decided, and who is coming, one per line. */
export function eventDescription(event: Pick<CalendarEvent, 'note' | 'going' | 'interested' | 'start'>): string {
  return [
    event.note ? event.note.trim() : null,
    event.start ? null : 'Time to be decided.',
    event.going.length > 0 ? `Going: ${event.going.join(', ')}` : 'Nobody is marked Going yet.',
    event.interested.length > 0 ? `Interested: ${event.interested.join(', ')}` : null,
  ]
    .filter(Boolean)
    .join('\n');
}

/** A text value: backslash, semicolon and comma escaped, a line break written as \n, other control characters dropped. */
export function escapeText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, '');
}

const encoder = new TextEncoder();

/**
 * One content line folded so that no line is longer than 75 octets (bytes of
 * UTF-8), not counting the line break. A continuation line starts with one
 * space, which counts towards its 75. A character is never split.
 */
export function foldLine(line: string): string {
  if (encoder.encode(line).length <= 75) return line;
  const lines: string[] = [];
  let current = '';
  let size = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (size + bytes > 75) {
      lines.push(current);
      current = ' ';
      size = 1;
    }
    current += char;
    size += bytes;
  }
  lines.push(current);
  return lines.join('\r\n');
}

/** The UID of a session's event: the same every time, so a calendar updates the event instead of adding another. */
export function eventUid(sessionId: string): string {
  return `session-${sessionId}@pass-tracker`;
}

/** The unfolded content lines of one VEVENT. */
function eventLines(event: CalendarEvent, now: number): string[] {
  const span = eventSpan(event);
  return [
    'BEGIN:VEVENT',
    `UID:${eventUid(event.id)}`,
    `DTSTAMP:${utcStamp(now)}`,
    ...(span.allDay
      ? [`DTSTART;VALUE=DATE:${dateStamp(span.start)}`, `DTEND;VALUE=DATE:${dateStamp(span.end)}`]
      : [`DTSTART:${utcStamp(span.start)}`, `DTEND:${utcStamp(span.end)}`]),
    `SUMMARY:${escapeText(eventTitle(event))}`,
    ...(event.location ? [`LOCATION:${escapeText(event.location)}`] : []),
    `DESCRIPTION:${escapeText(eventDescription(event))}`,
    // An all-day session should not block the day out as busy.
    `TRANSP:${span.allDay ? 'TRANSPARENT' : 'OPAQUE'}`,
    'END:VEVENT',
  ];
}

export interface CalendarOptions {
  /** The moment the text is made: every event's DTSTAMP. */
  now: number;
  /** The calendar's name, for a feed: "Pass tracker: Friday Climbers". Left out for a single event. */
  name?: string;
  /** A line about what the calendar holds, for a feed. */
  description?: string;
}

/** A whole iCalendar file: CRLF line endings, folded lines, ending with a line break. */
export function buildCalendar(events: readonly CalendarEvent[], options: CalendarOptions): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${PRODID}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...(options.name
      ? [
          // NAME and REFRESH-INTERVAL are the standard ones (RFC 7986); the X- ones are what most apps read.
          `NAME:${escapeText(options.name)}`,
          `X-WR-CALNAME:${escapeText(options.name)}`,
          ...(options.description
            ? [`DESCRIPTION:${escapeText(options.description)}`, `X-WR-CALDESC:${escapeText(options.description)}`]
            : []),
          `REFRESH-INTERVAL;VALUE=DURATION:${REFRESH_INTERVAL}`,
          `X-PUBLISHED-TTL:${REFRESH_INTERVAL}`,
        ]
      : []),
    ...events.flatMap((event) => eventLines(event, options.now)),
    'END:VCALENDAR',
  ];
  return lines.map(foldLine).join('\r\n') + '\r\n';
}

// ------------------------------------------------------------- the feed

/** What the database returns for a feed key (get_calendar_feed). Null = no such feed. */
export interface FeedData {
  group: { name: string; time_zone: string };
  member: { name: string };
  sessions: FeedSession[];
}

export interface FeedSession {
  id: string;
  gym_name: string | null;
  outlet_name: string | null;
  place_name: string | null;
  /** Already worked out: the one-time place's zone, else the gym's, else the group's. */
  time_zone: string;
  session_date: ISODate;
  start_time: ClockTime | null;
  end_time: ClockTime | null;
  note: string | null;
  /** The feed owner's own answer; only these two are ever in a feed. */
  status: 'going' | 'interested';
  going: string[];
  interested: string[];
}

/** "Boulder Hall · East" for the title and "Boulder Hall, East" for the location. */
export function placeNames(gymName: string | null, outletName: string | null, placeName: string | null): { place: string; location: string } {
  if (gymName === null) {
    const place = placeName ?? 'Somewhere else';
    return { place, location: place };
  }
  const parts = [gymName, outletName].filter((part): part is string => Boolean(part));
  return { place: parts.join(' · '), location: parts.join(', ') };
}

/** "Pass tracker: Friday Climbers" */
export function calendarName(groupName: string): string {
  return `Pass tracker: ${groupName}`;
}

/** A member's feed as iCalendar text. Anything that is not Going or Interested is left out, whatever was sent. */
export function buildFeed(feed: FeedData, now: number): string {
  const events = feed.sessions
    .filter((s) => s.status === 'going' || s.status === 'interested')
    .map((s): CalendarEvent => ({
      id: s.id,
      ...placeNames(s.gym_name, s.outlet_name, s.place_name),
      zone: s.time_zone,
      date: s.session_date,
      start: s.start_time,
      end: s.end_time,
      note: s.note,
      going: s.going ?? [],
      interested: s.interested ?? [],
      interestedOnly: s.status === 'interested',
    }));
  return buildCalendar(events, {
    now,
    name: calendarName(feed.group.name),
    description: `Planned sessions ${feed.member.name} is going to or interested in. Updated from the app; changes made in the calendar are not sent back.`,
  });
}
