/**
 * Links and text for getting a session out of the app: Google Calendar's
 * pre-filled event page, the addresses of a member's calendar feed, and the
 * message for "Share to chat".
 *
 * Pure: no React, no DOM. Everything is worked out from its arguments.
 */
import type { ClockTime, ISODate } from '../core/ledger';
import { formatLongDateYear } from './dates';
import { dateStamp, eventDescription, eventSpan, eventTitle, utcStamp, type CalendarEvent } from './ical';
import { formatClockRange, zoneLabel, resolveZone } from './timezones';

/**
 * Google Calendar's "new event" page, filled in. A timed session is given in
 * UTC, which Google shows in the person's own zone; a day-only one is all-day.
 */
export function googleEventLink(event: CalendarEvent): string {
  const span = eventSpan(event);
  const dates = span.allDay ? `${dateStamp(span.start)}/${dateStamp(span.end)}` : `${utcStamp(span.start)}/${utcStamp(span.end)}`;
  const params = new URLSearchParams({ action: 'TEMPLATE', text: eventTitle(event), dates, details: eventDescription(event) });
  if (event.location) params.set('location', event.location);
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

/** "boulder-hall-east-2026-12-12.ics" */
export function eventFileName(event: Pick<CalendarEvent, 'place' | 'date'>): string {
  const name = event.place
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  return `${name || 'session'}-${event.date}.ics`;
}

export interface FeedLinks {
  /** The feed's address: what "Copy link" copies. */
  https: string;
  /** The same address as webcal://, which Apple Calendar and Outlook open as "subscribe". */
  webcal: string;
  /** Google Calendar's "add by URL" page with the feed filled in. */
  google: string;
}

/** The addresses of a member's feed on the site at `origin` ("https://example.com"). */
export function feedLinks(origin: string, feedKey: string): FeedLinks {
  const https = `${origin.replace(/\/+$/, '')}/feed/${feedKey}.ics`;
  const webcal = https.replace(/^https?:\/\//, 'webcal://');
  return { https, webcal, google: `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}` };
}

export interface ShareInput {
  place: string;
  date: ISODate;
  start: ClockTime | null;
  end: ClockTime | null;
  /** The zone the times are in. */
  zone: string;
  going: string[];
  interested: string[];
  note: string | null;
  /** The session's address in the app. */
  url: string;
}

export interface ShareMessage {
  title: string;
  text: string;
  url: string;
}

/**
 * What "Share to chat" sends: the place, the day and time with the zone's
 * name, and who is going, with the session's link.
 */
export function shareMessage(input: ShareInput): ShareMessage {
  const when = input.start
    ? `${formatLongDateYear(input.date)}, ${formatClockRange(input.start.slice(0, 5), input.end ? input.end.slice(0, 5) : null)} (${zoneLabel(resolveZone(input.zone))})`
    : `${formatLongDateYear(input.date)}, time to be decided`;
  const text = [
    `Climbing: ${input.place}`,
    when,
    input.going.length > 0 ? `Going: ${input.going.join(', ')}` : 'Nobody is marked Going yet.',
    input.interested.length > 0 ? `Interested: ${input.interested.join(', ')}` : null,
    input.note ? `“${input.note}”` : null,
  ]
    .filter(Boolean)
    .join('\n');
  return { title: `Climbing: ${input.place}`, text, url: input.url };
}

/** The message as one piece of text, for the clipboard when the device cannot share. */
export function shareAsText(message: ShareMessage): string {
  return `${message.text}\n${message.url}`;
}
