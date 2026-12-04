import { describe, expect, it } from 'vitest';
import { eventFileName, feedLinks, googleEventLink, shareAsText, shareMessage, type ShareInput } from './calendarLinks';
import type { CalendarEvent } from './ical';

function event(over: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id: 's1',
    place: 'Boulder Hall · East',
    location: 'Boulder Hall, East',
    zone: 'Asia/Singapore',
    date: '2026-12-12',
    start: '19:00',
    end: '21:30',
    note: 'Dinner after',
    going: ['Ana', 'Ben'],
    interested: ['Cho'],
    interestedOnly: false,
    ...over,
  };
}

describe('googleEventLink', () => {
  it('fills in the title, the times in UTC, the details and the place', () => {
    const url = new URL(googleEventLink(event()));
    expect(`${url.origin}${url.pathname}`).toBe('https://calendar.google.com/calendar/render');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      action: 'TEMPLATE',
      text: 'Boulder Hall · East',
      dates: '20261212T110000Z/20261212T133000Z',
      details: 'Dinner after\nGoing: Ana, Ben\nInterested: Cho',
      location: 'Boulder Hall, East',
    });
  });

  it('gives a session with no end two hours, and marks an Interested one', () => {
    const url = new URL(googleEventLink(event({ end: null, interestedOnly: true })));
    expect(url.searchParams.get('dates')).toBe('20261212T110000Z/20261212T130000Z');
    expect(url.searchParams.get('text')).toBe('Boulder Hall · East (interested)');
  });

  it('converts from the place’s own zone, across the date line', () => {
    const url = new URL(googleEventLink(event({ zone: 'Asia/Tokyo', date: '2026-12-20', start: '07:30', end: '09:00' })));
    expect(url.searchParams.get('dates')).toBe('20261219T223000Z/20261220T000000Z');
  });

  it('makes a day-only session an all-day event ending the next day', () => {
    const url = new URL(googleEventLink(event({ start: null, end: null, date: '2026-12-31' })));
    expect(url.searchParams.get('dates')).toBe('20261231/20270101');
    expect(url.searchParams.get('details')).toBe('Dinner after\nTime to be decided.\nGoing: Ana, Ben\nInterested: Cho');
  });

  it('encodes awkward characters so the link stays one link', () => {
    const link = googleEventLink(event({ place: 'Rock & Rope #1 + café?', location: 'Rock & Rope #1 + café?' }));
    expect(link).not.toMatch(/[ #]/);
    expect(new URL(link).searchParams.get('text')).toBe('Rock & Rope #1 + café?');
    expect(new URL(link).searchParams.get('location')).toBe('Rock & Rope #1 + café?');
  });
});

describe('eventFileName', () => {
  it('is the place and the date, in plain letters', () => {
    expect(eventFileName(event())).toBe('boulder-hall-east-2026-12-12.ics');
    expect(eventFileName(event({ place: 'Café Wall!' }))).toBe('cafe-wall-2026-12-12.ics');
  });

  it('still has a name when the place has no plain letters', () => {
    expect(eventFileName(event({ place: '攀岩館' }))).toBe('session-2026-12-12.ics');
  });
});

describe('feedLinks', () => {
  const key = 'k'.repeat(64);

  it('gives the https address, the webcal one and Google’s add-by-URL page', () => {
    expect(feedLinks('https://passes.example', key)).toEqual({
      https: `https://passes.example/feed/${key}.ics`,
      webcal: `webcal://passes.example/feed/${key}.ics`,
      google: `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(`webcal://passes.example/feed/${key}.ics`)}`,
    });
  });

  it('works on a local address with a port, and ignores a trailing slash', () => {
    const links = feedLinks('http://127.0.0.1:8787/', key);
    expect(links.https).toBe(`http://127.0.0.1:8787/feed/${key}.ics`);
    expect(links.webcal).toBe(`webcal://127.0.0.1:8787/feed/${key}.ics`);
    expect(new URL(links.google).searchParams.get('cid')).toBe(links.webcal);
  });
});

describe('shareMessage', () => {
  const input: ShareInput = {
    place: 'Boulder Hall · East',
    date: '2026-12-12',
    start: '19:00',
    end: '21:30',
    zone: 'Asia/Singapore',
    going: ['Ana', 'Ben'],
    interested: [],
    note: null,
    url: 'https://passes.example/g/tok/plan/session/s1',
  };

  it('says the place, the day and time with its zone, and who is going', () => {
    expect(shareMessage(input)).toEqual({
      title: 'Climbing: Boulder Hall · East',
      text: 'Climbing: Boulder Hall · East\nSaturday 12 December 2026, 7:00 pm to 9:30 pm (Singapore time)\nGoing: Ana, Ben',
      url: 'https://passes.example/g/tok/plan/session/s1',
    });
  });

  it('names the place’s own zone, adds who is interested and the note', () => {
    const message = shareMessage({ ...input, zone: 'Asia/Tokyo', end: null, interested: ['Cho'], note: 'Bring chalk' });
    expect(message.text).toBe(
      'Climbing: Boulder Hall · East\nSaturday 12 December 2026, 7:00 pm (Tokyo time)\nGoing: Ana, Ben\nInterested: Cho\n“Bring chalk”',
    );
  });

  it('says when the time is still to be decided and when nobody is going', () => {
    expect(shareMessage({ ...input, start: null, end: null, going: [] }).text).toBe(
      'Climbing: Boulder Hall · East\nSaturday 12 December 2026, time to be decided\nNobody is marked Going yet.',
    );
  });

  it('as plain text ends with the link on its own line', () => {
    expect(shareAsText(shareMessage(input)).split('\n').at(-1)).toBe('https://passes.example/g/tok/plan/session/s1');
  });
});
