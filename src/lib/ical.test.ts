import ICAL from 'ical.js';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DURATION_MINUTES,
  buildCalendar,
  buildFeed,
  calendarName,
  escapeText,
  eventDescription,
  eventSpan,
  eventTitle,
  eventUid,
  foldLine,
  placeNames,
  utcStamp,
  type CalendarEvent,
  type FeedData,
  type FeedSession,
} from './ical';

const NOW = Date.UTC(2026, 11, 4, 3, 4, 5);
const bytes = (text: string) => new TextEncoder().encode(text).length;

function event(over: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id: '11111111-2222-3333-4444-555555555555',
    place: 'Boulder Hall · East',
    location: 'Boulder Hall, East',
    zone: 'Asia/Singapore',
    date: '2026-12-12',
    start: '19:00',
    end: '21:30',
    note: null,
    going: ['Ana', 'Ben'],
    interested: [],
    interestedOnly: false,
    ...over,
  };
}

/** The content lines with folding undone, the way a calendar app reads them. */
function unfold(text: string): string[] {
  return text.replace(/\r\n[ \t]/g, '').split('\r\n');
}

/** The value of the first content line called `name` (parameters ignored). */
function value(text: string, name: string): string | undefined {
  const line = unfold(text).find((l) => l.startsWith(`${name}:`) || l.startsWith(`${name};`));
  return line?.slice(line.indexOf(':') + 1);
}

/** The events as an independent parser (ical.js) reads them. */
function parse(text: string) {
  const calendar = new ICAL.Component(ICAL.parse(text));
  return {
    calendar,
    events: calendar.getAllSubcomponents('vevent').map((v) => new ICAL.Event(v)),
  };
}

describe('escapeText', () => {
  it('escapes backslashes, semicolons and commas', () => {
    expect(escapeText('a\\b; c, d')).toBe('a\\\\b\\; c\\, d');
  });

  it('writes every kind of line break as \\n', () => {
    expect(escapeText('one\ntwo\r\nthree\rfour')).toBe('one\\ntwo\\nthree\\nfour');
  });

  it('drops other control characters and leaves colons and quotes alone', () => {
    expect(escapeText('tab\there \u0007 "7:00 pm"')).toBe('tabhere  "7:00 pm"');
  });

  it('escapes a backslash before the characters it protects, so nothing is escaped twice', () => {
    expect(escapeText('\\,')).toBe('\\\\\\,');
  });
});

describe('foldLine', () => {
  it('leaves a line of 75 octets alone', () => {
    const line = `SUMMARY:${'x'.repeat(67)}`;
    expect(bytes(line)).toBe(75);
    expect(foldLine(line)).toBe(line);
  });

  it('folds a line of 76 octets after the 75th, and the rest starts with a space', () => {
    const line = `SUMMARY:${'x'.repeat(68)}`;
    expect(foldLine(line)).toBe(`${line.slice(0, 75)}\r\n ${line.slice(75)}`);
  });

  it('keeps every folded line within 75 octets, the leading space included', () => {
    const folded = foldLine(`DESCRIPTION:${'abcdefghij'.repeat(40)}`).split('\r\n');
    expect(folded.length).toBeGreaterThan(5);
    expect(folded[0]).toHaveLength(75);
    for (const part of folded.slice(1)) {
      expect(part.startsWith(' ')).toBe(true);
      expect(bytes(part)).toBeLessThanOrEqual(75);
    }
    expect(folded.slice(1, -1).every((part) => bytes(part) === 75)).toBe(true);
  });

  it('counts octets, not characters, and never splits a character', () => {
    // Each of these is three octets in UTF-8; an emoji is four and is two UTF-16 units.
    const line = `SUMMARY:${'攀岩館'.repeat(20)}🧗🧗🧗 end`;
    const folded = foldLine(line);
    for (const part of folded.split('\r\n')) expect(bytes(part)).toBeLessThanOrEqual(75);
    // Unfolding gives back exactly the same text: no character was cut in two.
    expect(folded.replace(/\r\n /g, '')).toBe(line);
    expect(folded).not.toContain('�');
    // 8 octets of name, then 22 characters of 3 octets fit (74); the 23rd would make 77.
    expect(folded.split('\r\n')[0]).toBe(`SUMMARY:${'攀岩館'.repeat(20).slice(0, 22)}`);
  });
});

describe('eventSpan', () => {
  it('turns a wall-clock time in Singapore into UTC', () => {
    const span = eventSpan(event());
    expect(span.allDay).toBe(false);
    expect([utcStamp(span.start as number), utcStamp(span.end as number)]).toEqual(['20261212T110000Z', '20261212T133000Z']);
  });

  it('gives a session with no end the default two hours', () => {
    const span = eventSpan(event({ end: null }));
    expect((span.end as number) - (span.start as number)).toBe(DEFAULT_DURATION_MINUTES * 60_000);
    expect(DEFAULT_DURATION_MINUTES).toBe(120);
  });

  it('rolls back to the day before in UTC for an early morning in Tokyo', () => {
    const span = eventSpan(event({ zone: 'Asia/Tokyo', date: '2026-12-20', start: '07:30', end: '09:00' }));
    expect([utcStamp(span.start as number), utcStamp(span.end as number)]).toEqual(['20261219T223000Z', '20261220T000000Z']);
  });

  it('rolls forward to the next day in UTC for an evening in Los Angeles', () => {
    const span = eventSpan(event({ zone: 'America/Los_Angeles', date: '2026-12-31', start: '19:00', end: '21:00' }));
    expect([utcStamp(span.start as number), utcStamp(span.end as number)]).toEqual(['20270101T030000Z', '20270101T050000Z']);
  });

  it('uses the offset in force on the day: summer and winter in Paris', () => {
    const summer = eventSpan(event({ zone: 'Europe/Paris', date: '2026-07-10', start: '18:00', end: '20:00' }));
    const winter = eventSpan(event({ zone: 'Europe/Paris', date: '2026-12-10', start: '18:00', end: '20:00' }));
    expect(utcStamp(summer.start as number)).toBe('20260710T160000Z');
    expect(utcStamp(winter.start as number)).toBe('20261210T170000Z');
  });

  it('handles the days the clocks change in New York', () => {
    // 8 March 2026: 02:00 jumps to 03:00. 10:00 that day is already on summer time (UTC-4).
    expect(utcStamp(eventSpan(event({ zone: 'America/New_York', date: '2026-03-08', start: '10:00', end: null })).start as number)).toBe(
      '20260308T140000Z',
    );
    // The day before is still winter time (UTC-5).
    expect(utcStamp(eventSpan(event({ zone: 'America/New_York', date: '2026-03-07', start: '10:00', end: null })).start as number)).toBe(
      '20260307T150000Z',
    );
    // 1 November 2026: clocks go back at 02:00. A session from 00:30 to 03:00 lasts three and a half hours.
    const back = eventSpan(event({ zone: 'America/New_York', date: '2026-11-01', start: '00:30', end: '03:00' }));
    expect([utcStamp(back.start as number), utcStamp(back.end as number)]).toEqual(['20261101T043000Z', '20261101T080000Z']);
  });

  it('accepts the HH:MM:SS a database may send', () => {
    const span = eventSpan(event({ start: '19:00:00', end: '21:30:00' }));
    expect(utcStamp(span.start as number)).toBe('20261212T110000Z');
    expect(utcStamp(span.end as number)).toBe('20261212T133000Z');
  });

  it('treats a zone this device does not know as the default zone', () => {
    expect(utcStamp(eventSpan(event({ zone: 'Mars/Olympus' })).start as number)).toBe('20261212T110000Z');
  });

  it('makes a day-only session an all-day event that ends the next day', () => {
    expect(eventSpan(event({ start: null, end: null }))).toEqual({ allDay: true, start: '2026-12-12', end: '2026-12-13' });
    expect(eventSpan(event({ start: null, end: null, date: '2026-12-31' }))).toEqual({ allDay: true, start: '2026-12-31', end: '2027-01-01' });
    expect(eventSpan(event({ start: null, end: null, date: '2028-02-28' }))).toEqual({ allDay: true, start: '2028-02-28', end: '2028-02-29' });
  });
});

describe('titles and descriptions', () => {
  it('marks an Interested session in the title', () => {
    expect(eventTitle(event())).toBe('Boulder Hall · East');
    expect(eventTitle(event({ interestedOnly: true }))).toBe('Boulder Hall · East (interested)');
  });

  it('lists the note, who is going and who is interested', () => {
    expect(eventDescription(event({ note: ' Dinner after ', interested: ['Cho'] }))).toBe('Dinner after\nGoing: Ana, Ben\nInterested: Cho');
  });

  it('says so when nobody is going, and when the time is still to be decided', () => {
    expect(eventDescription(event({ going: [], start: null, end: null }))).toBe('Time to be decided.\nNobody is marked Going yet.');
  });

  it('names a gym with its outlet, or a one-time place', () => {
    expect(placeNames('Boulder Hall', 'East', null)).toEqual({ place: 'Boulder Hall · East', location: 'Boulder Hall, East' });
    expect(placeNames('Cliff Lab', null, null)).toEqual({ place: 'Cliff Lab', location: 'Cliff Lab' });
    expect(placeNames(null, null, 'Dairy Farm crag')).toEqual({ place: 'Dairy Farm crag', location: 'Dairy Farm crag' });
  });
});

describe('buildCalendar', () => {
  it('writes one timed event, exactly', () => {
    expect(buildCalendar([event({ note: 'Dinner after' })], { now: NOW })).toBe(
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//pass-tracker//Planned sessions//EN',
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
        'BEGIN:VEVENT',
        'UID:session-11111111-2222-3333-4444-555555555555@pass-tracker',
        'DTSTAMP:20261204T030405Z',
        'DTSTART:20261212T110000Z',
        'DTEND:20261212T133000Z',
        'SUMMARY:Boulder Hall · East',
        'LOCATION:Boulder Hall\\, East',
        'DESCRIPTION:Dinner after\\nGoing: Ana\\, Ben',
        'TRANSP:OPAQUE',
        'END:VEVENT',
        'END:VCALENDAR',
        '',
      ].join('\r\n'),
    );
  });

  it('writes a day-only session as an all-day VALUE=DATE event', () => {
    const text = buildCalendar([event({ start: null, end: null })], { now: NOW });
    expect(text).toContain('\r\nDTSTART;VALUE=DATE:20261212\r\n');
    expect(text).toContain('\r\nDTEND;VALUE=DATE:20261213\r\n');
    expect(text).toContain('\r\nTRANSP:TRANSPARENT\r\n');
    expect(text).not.toMatch(/DTSTART:\d/);
  });

  it('uses only CRLF line endings and ends with one', () => {
    const text = buildCalendar([event({ note: 'line one\nline two' })], { now: NOW });
    expect(text.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(text.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
  });

  it('keeps every line within 75 octets however long the text is', () => {
    const text = buildCalendar(
      [
        event({
          place: 'A very long one-time place name with 攀岩館 and a 🧗 in it, 60 ch',
          location: 'A very long one-time place name with 攀岩館 and a 🧗 in it, 60 ch',
          note: 'é'.repeat(200),
          going: Array.from({ length: 12 }, (_, i) => `Member number ${i + 1}`),
          interested: ['Zoë', 'Łukasz', '李'],
        }),
      ],
      { now: NOW, name: `Pass tracker: ${'Friday Climbers '.repeat(8)}` },
    );
    for (const line of text.split('\r\n')) expect(bytes(line)).toBeLessThanOrEqual(75);
    expect(value(text, 'SUMMARY')).toBe('A very long one-time place name with 攀岩館 and a 🧗 in it\\, 60 ch');
    expect(value(text, 'DESCRIPTION')).toContain(`${'é'.repeat(200)}\\nGoing: Member number 1\\, Member number 2`);
    expect(value(text, 'DESCRIPTION')).toContain('Interested: Zoë\\, Łukasz\\, 李');
  });

  it('gives a session the same UID every time, and different sessions different ones', () => {
    const first = buildCalendar([event()], { now: NOW });
    const later = buildCalendar([event({ date: '2026-12-19', start: '10:00', end: null })], { now: NOW + 86_400_000 });
    expect(value(first, 'UID')).toBe(eventUid(event().id));
    expect(value(later, 'UID')).toBe(value(first, 'UID'));
    expect(eventUid('a')).not.toBe(eventUid('b'));
  });

  it('adds a name and a refresh interval only for a named calendar', () => {
    const named = buildCalendar([], { now: NOW, name: calendarName('Friday; Climbers'), description: 'What it holds' });
    expect(unfold(named)).toEqual([
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//pass-tracker//Planned sessions//EN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'NAME:Pass tracker: Friday\\; Climbers',
      'X-WR-CALNAME:Pass tracker: Friday\\; Climbers',
      'DESCRIPTION:What it holds',
      'X-WR-CALDESC:What it holds',
      'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
      'X-PUBLISHED-TTL:PT1H',
      'END:VCALENDAR',
      '',
    ]);
    const single = buildCalendar([event()], { now: NOW });
    expect(single).not.toContain('X-WR-CALNAME');
    expect(single).not.toContain('REFRESH-INTERVAL');
  });

  it('leaves out an empty location', () => {
    expect(buildCalendar([event({ location: '' })], { now: NOW })).not.toContain('LOCATION');
  });
});

describe('what an independent parser makes of it (ical.js)', () => {
  it('reads a timed event back with the same moment, title, place and text', () => {
    const text = buildCalendar(
      [event({ note: 'Bring chalk; shoes, tape\nand a "towel" \\ maybe', interested: ['Cho'], interestedOnly: true })],
      { now: NOW },
    );
    const { calendar, events } = parse(text);
    expect(calendar.getFirstPropertyValue('version')).toBe('2.0');
    expect(calendar.getFirstPropertyValue('prodid')).toBe('-//pass-tracker//Planned sessions//EN');
    expect(events).toHaveLength(1);
    const [e] = events;
    expect(e.uid).toBe('session-11111111-2222-3333-4444-555555555555@pass-tracker');
    expect(e.summary).toBe('Boulder Hall · East (interested)');
    expect(e.location).toBe('Boulder Hall, East');
    expect(e.description).toBe('Bring chalk; shoes, tape\nand a "towel" \\ maybe\nGoing: Ana, Ben\nInterested: Cho');
    expect(e.startDate.isDate).toBe(false);
    expect(e.startDate.zone.tzid).toBe('UTC');
    expect(e.startDate.toJSDate().toISOString()).toBe('2026-12-12T11:00:00.000Z');
    expect(e.endDate.toJSDate().toISOString()).toBe('2026-12-12T13:30:00.000Z');
    expect(e.component.getFirstPropertyValue('dtstamp')?.toString()).toBe('2026-12-04T03:04:05Z');
  });

  it('reads a day-only event back as a date with no time', () => {
    const { events } = parse(buildCalendar([event({ start: null, end: null })], { now: NOW }));
    expect(events[0].startDate.isDate).toBe(true);
    expect(events[0].startDate.toString()).toBe('2026-12-12');
    expect(events[0].endDate.toString()).toBe('2026-12-13');
    expect(events[0].duration.toString()).toBe('P1D');
  });

  it('reads long folded non-ASCII text back unchanged', () => {
    const place = 'クライミングジム 攀岩館 🧗 Kletterhalle Zürich-Süd, Außenstelle';
    const note = `${'Très long: '.repeat(15)}fin`;
    const { events } = parse(buildCalendar([event({ place, location: place, note })], { now: NOW }));
    expect(events[0].summary).toBe(place);
    expect(events[0].location).toBe(place);
    expect(events[0].description).toBe(`${note}\nGoing: Ana, Ben`);
  });

  it('reads a whole feed back, each event with its own moment', () => {
    const { calendar, events } = parse(buildFeed(feed(), NOW));
    expect(calendar.getFirstPropertyValue('x-wr-calname')).toBe('Pass tracker: Friday Climbers');
    expect(calendar.getFirstPropertyValue('name')).toBe('Pass tracker: Friday Climbers');
    expect(calendar.getFirstPropertyValue('refresh-interval')?.toString()).toBe('PT1H');
    expect(events.map((e) => [e.summary, e.startDate.toString()])).toEqual([
      ['Boulder Hall · East', '2026-12-12T11:00:00Z'],
      ['Dairy Farm crag (interested)', '2026-12-13'],
      ['Tokyo Wall', '2026-12-19T22:30:00Z'],
    ]);
  });
});

function feedSession(over: Partial<FeedSession>): FeedSession {
  return {
    id: 'aaaaaaaa-0000-0000-0000-000000000001',
    gym_name: 'Boulder Hall',
    outlet_name: 'East',
    place_name: null,
    time_zone: 'Asia/Singapore',
    session_date: '2026-12-12',
    start_time: '19:00',
    end_time: '21:00',
    note: null,
    status: 'going',
    going: ['Ana'],
    interested: [],
    ...over,
  };
}

function feed(): FeedData {
  return {
    group: { name: 'Friday Climbers', time_zone: 'Asia/Singapore' },
    member: { name: 'Ana' },
    sessions: [
      feedSession({}),
      feedSession({
        id: 'aaaaaaaa-0000-0000-0000-000000000002',
        gym_name: null,
        outlet_name: null,
        place_name: 'Dairy Farm crag',
        session_date: '2026-12-13',
        start_time: null,
        end_time: null,
        status: 'interested',
        going: ['Ben'],
        interested: ['Ana'],
      }),
      feedSession({
        id: 'aaaaaaaa-0000-0000-0000-000000000003',
        gym_name: 'Tokyo Wall',
        outlet_name: null,
        time_zone: 'Asia/Tokyo',
        session_date: '2026-12-20',
        start_time: '07:30',
        end_time: null,
      }),
    ],
  };
}

describe('buildFeed', () => {
  it('names the calendar after the group and says what it holds', () => {
    const text = buildFeed(feed(), NOW);
    expect(value(text, 'X-WR-CALNAME')).toBe('Pass tracker: Friday Climbers');
    expect(value(text, 'X-WR-CALDESC')).toContain('Planned sessions Ana is going to or interested in.');
  });

  it('writes each session with its place, zone and answer', () => {
    const lines = unfold(buildFeed(feed(), NOW));
    expect(lines.filter((l) => l.startsWith('SUMMARY:'))).toEqual([
      'SUMMARY:Boulder Hall · East',
      'SUMMARY:Dairy Farm crag (interested)',
      'SUMMARY:Tokyo Wall',
    ]);
    expect(lines.filter((l) => l.startsWith('DTSTART'))).toEqual([
      'DTSTART:20261212T110000Z',
      'DTSTART;VALUE=DATE:20261213',
      'DTSTART:20261219T223000Z',
    ]);
    expect(lines.filter((l) => l.startsWith('DTEND'))).toEqual(['DTEND:20261212T130000Z', 'DTEND;VALUE=DATE:20261214', 'DTEND:20261220T003000Z']);
    expect(lines.filter((l) => l.startsWith('LOCATION:'))).toEqual(['LOCATION:Boulder Hall\\, East', 'LOCATION:Dairy Farm crag', 'LOCATION:Tokyo Wall']);
  });

  it('leaves out anything that is not Going or Interested, whatever was sent', () => {
    const data = feed();
    data.sessions.push(feedSession({ id: 'x', gym_name: 'Declined Wall', status: 'declined' as never }));
    expect(buildFeed(data, NOW)).not.toContain('Declined Wall');
  });

  it('is an empty but valid calendar when there are no sessions', () => {
    const text = buildFeed({ ...feed(), sessions: [] }, NOW);
    expect(text).not.toContain('VEVENT');
    expect(parse(text).events).toEqual([]);
  });
});
