import { describe, expect, it } from 'vitest';
import {
  COMMON_TIME_ZONES,
  DEFAULT_TIME_ZONE,
  TIME_TO_BE_DECIDED,
  describeSessionTime,
  deviceTimeZone,
  forYouLine,
  formatClock,
  formatClockRange,
  isClockTime,
  isTimeZone,
  offsetMinutes,
  resolveZone,
  sessionTimes,
  timeZoneList,
  timeZoneOptionLabel,
  timeZoneOptions,
  wallClockIn,
  zoneCity,
  zoneLabel,
  zonedInstant,
} from './timezones';

/** A moment written the long way, so the expected values can be read. */
const utc = (y: number, mo: number, d: number, h: number, mi = 0) => Date.UTC(y, mo - 1, d, h, mi);

describe('isTimeZone and resolveZone', () => {
  it('accepts IANA names this device knows, and UTC', () => {
    for (const zone of ['Asia/Singapore', 'Asia/Tokyo', 'Europe/London', 'America/New_York', 'Asia/Kolkata', 'America/Argentina/Buenos_Aires', 'UTC']) {
      expect(isTimeZone(zone), zone).toBe(true);
    }
  });

  it('rejects everything else: unknown places, labels, offsets, abbreviations and blanks', () => {
    for (const zone of ['Mars/Olympus', 'Singapore time', 'Singapore', '+08:00', 'GMT+8', 'EST', '', '  ', 'Asia/Tokyo ', null, undefined, 8]) {
      expect(isTimeZone(zone), String(zone)).toBe(false);
    }
  });

  it('resolveZone takes the first usable candidate and falls back to Asia/Singapore', () => {
    expect(DEFAULT_TIME_ZONE).toBe('Asia/Singapore');
    expect(resolveZone('Asia/Tokyo', 'Europe/London')).toBe('Asia/Tokyo');
    expect(resolveZone(null, undefined, 'Europe/London')).toBe('Europe/London');
    expect(resolveZone('Nowhere/Special', 'Asia/Seoul')).toBe('Asia/Seoul');
    expect(resolveZone(null)).toBe('Asia/Singapore');
    expect(resolveZone()).toBe('Asia/Singapore');
  });

  it('the device zone is always a usable zone', () => {
    expect(isTimeZone(deviceTimeZone())).toBe(true);
  });
});

describe('offsetMinutes', () => {
  it('knows whole-hour, half-hour and quarter-hour zones', () => {
    const noon = utc(2026, 12, 5, 12);
    expect(offsetMinutes(noon, 'Asia/Singapore')).toBe(480);
    expect(offsetMinutes(noon, 'Asia/Tokyo')).toBe(540);
    expect(offsetMinutes(noon, 'Asia/Kolkata')).toBe(330);
    expect(offsetMinutes(noon, 'Asia/Kathmandu')).toBe(345);
    expect(offsetMinutes(noon, 'UTC')).toBe(0);
  });

  it('follows daylight saving time', () => {
    expect(offsetMinutes(utc(2026, 1, 15, 12), 'America/New_York')).toBe(-300);
    expect(offsetMinutes(utc(2026, 7, 15, 12), 'America/New_York')).toBe(-240);
    expect(offsetMinutes(utc(2026, 1, 15, 12), 'Europe/London')).toBe(0);
    expect(offsetMinutes(utc(2026, 7, 15, 12), 'Europe/London')).toBe(60);
    // The southern hemisphere is the other way round.
    expect(offsetMinutes(utc(2026, 1, 15, 12), 'Australia/Sydney')).toBe(660);
    expect(offsetMinutes(utc(2026, 7, 15, 12), 'Australia/Sydney')).toBe(600);
  });
});

describe('zonedInstant: a date and wall-clock time in a zone, as a moment', () => {
  it('converts in zones with no daylight saving', () => {
    expect(zonedInstant('2026-12-19', '19:00', 'Asia/Tokyo')).toBe(utc(2026, 12, 19, 10));
    expect(zonedInstant('2026-12-05', '14:00', 'Asia/Singapore')).toBe(utc(2026, 12, 5, 6));
    expect(zonedInstant('2026-12-05', '00:00', 'UTC')).toBe(utc(2026, 12, 5, 0));
  });

  it('handles half-hour and quarter-hour zones', () => {
    expect(zonedInstant('2026-06-01', '09:15', 'Asia/Kolkata')).toBe(utc(2026, 6, 1, 3, 45));
    expect(zonedInstant('2026-06-01', '00:10', 'Asia/Kolkata')).toBe(utc(2026, 5, 31, 18, 40));
    expect(zonedInstant('2026-06-01', '09:00', 'Asia/Kathmandu')).toBe(utc(2026, 6, 1, 3, 15));
  });

  it('crosses the date line both ways', () => {
    // Early morning in Tokyo is still the day before in UTC.
    expect(zonedInstant('2026-12-20', '00:30', 'Asia/Tokyo')).toBe(utc(2026, 12, 19, 15, 30));
    // Evening in New York is already the next day in UTC.
    expect(zonedInstant('2026-12-19', '19:00', 'America/New_York')).toBe(utc(2026, 12, 20, 0));
    expect(zonedInstant('2026-12-31', '23:30', 'Pacific/Auckland')).toBe(utc(2026, 12, 31, 10, 30));
    expect(zonedInstant('2027-01-01', '00:30', 'Pacific/Honolulu')).toBe(utc(2027, 1, 1, 10, 30));
  });

  it('uses winter and summer time in Europe/London', () => {
    expect(zonedInstant('2026-01-15', '12:00', 'Europe/London')).toBe(utc(2026, 1, 15, 12));
    expect(zonedInstant('2026-07-15', '12:00', 'Europe/London')).toBe(utc(2026, 7, 15, 11));
  });

  it('Europe/London, the night the clocks go forward (29 March 2026, 01:00 becomes 02:00)', () => {
    expect(zonedInstant('2026-03-29', '00:30', 'Europe/London')).toBe(utc(2026, 3, 29, 0, 30));
    expect(zonedInstant('2026-03-29', '02:00', 'Europe/London')).toBe(utc(2026, 3, 29, 1));
    expect(zonedInstant('2026-03-29', '19:00', 'Europe/London')).toBe(utc(2026, 3, 29, 18));
    // 01:30 does not exist that night: it is taken on the old offset, which reads 02:30.
    const skipped = zonedInstant('2026-03-29', '01:30', 'Europe/London');
    expect(skipped).toBe(utc(2026, 3, 29, 1, 30));
    expect(wallClockIn(skipped, 'Europe/London')).toEqual({ date: '2026-03-29', time: '02:30' });
  });

  it('Europe/London, the night the clocks go back (25 October 2026, 02:00 becomes 01:00)', () => {
    expect(zonedInstant('2026-10-25', '00:30', 'Europe/London')).toBe(utc(2026, 10, 24, 23, 30));
    // 01:30 happens twice: the first one, still on summer time, is meant.
    expect(zonedInstant('2026-10-25', '01:30', 'Europe/London')).toBe(utc(2026, 10, 25, 0, 30));
    expect(zonedInstant('2026-10-25', '02:30', 'Europe/London')).toBe(utc(2026, 10, 25, 2, 30));
    expect(zonedInstant('2026-10-25', '19:00', 'Europe/London')).toBe(utc(2026, 10, 25, 19));
  });

  it('America/New_York, the night the clocks go forward (8 March 2026, 02:00 becomes 03:00)', () => {
    expect(zonedInstant('2026-03-08', '01:59', 'America/New_York')).toBe(utc(2026, 3, 8, 6, 59));
    expect(zonedInstant('2026-03-08', '03:00', 'America/New_York')).toBe(utc(2026, 3, 8, 7));
    const skipped = zonedInstant('2026-03-08', '02:30', 'America/New_York');
    expect(skipped).toBe(utc(2026, 3, 8, 7, 30));
    expect(wallClockIn(skipped, 'America/New_York')).toEqual({ date: '2026-03-08', time: '03:30' });
    // The evening of the same day is on summer time.
    expect(zonedInstant('2026-03-08', '19:00', 'America/New_York')).toBe(utc(2026, 3, 8, 23));
    // And the evening before was on winter time.
    expect(zonedInstant('2026-03-07', '19:00', 'America/New_York')).toBe(utc(2026, 3, 8, 0));
  });

  it('America/New_York, the night the clocks go back (1 November 2026, 02:00 becomes 01:00)', () => {
    expect(zonedInstant('2026-11-01', '00:59', 'America/New_York')).toBe(utc(2026, 11, 1, 4, 59));
    expect(zonedInstant('2026-11-01', '01:30', 'America/New_York')).toBe(utc(2026, 11, 1, 5, 30));
    expect(zonedInstant('2026-11-01', '02:00', 'America/New_York')).toBe(utc(2026, 11, 1, 7));
    expect(zonedInstant('2026-11-01', '19:00', 'America/New_York')).toBe(utc(2026, 11, 2, 0));
  });

  it('round-trips through wallClockIn for every hour of a year in zones of each kind', () => {
    for (const zone of ['Asia/Singapore', 'Asia/Kolkata', 'Europe/London', 'America/New_York', 'Australia/Lord_Howe', 'Pacific/Auckland']) {
      for (let instant = utc(2026, 1, 1, 0); instant < utc(2027, 1, 1, 0); instant += 7 * 3_600_000 + 15 * 60_000) {
        const { date, time } = wallClockIn(instant, zone);
        const back = zonedInstant(date, time, zone);
        // A reading that happens twice comes back as the first of the two, at most an hour earlier.
        expect(wallClockIn(back, zone), `${zone} ${date} ${time}`).toEqual({ date, time });
        expect(instant - back === 0 || (instant - back > 0 && instant - back <= 3_600_000), `${zone} ${date} ${time}`).toBe(true);
      }
    }
  });
});

describe('wallClockIn: a moment on another zone’s clock', () => {
  it('shows the same moment in different zones', () => {
    const tokyoEvening = utc(2026, 12, 19, 10);
    expect(wallClockIn(tokyoEvening, 'Asia/Tokyo')).toEqual({ date: '2026-12-19', time: '19:00' });
    expect(wallClockIn(tokyoEvening, 'Asia/Singapore')).toEqual({ date: '2026-12-19', time: '18:00' });
    expect(wallClockIn(tokyoEvening, 'Asia/Kolkata')).toEqual({ date: '2026-12-19', time: '15:30' });
    expect(wallClockIn(tokyoEvening, 'Europe/London')).toEqual({ date: '2026-12-19', time: '10:00' });
    expect(wallClockIn(tokyoEvening, 'America/New_York')).toEqual({ date: '2026-12-19', time: '05:00' });
  });

  it('rolls the date over, forwards and backwards', () => {
    expect(wallClockIn(utc(2026, 12, 19, 15, 30), 'Asia/Tokyo')).toEqual({ date: '2026-12-20', time: '00:30' });
    expect(wallClockIn(utc(2026, 12, 20, 0), 'America/New_York')).toEqual({ date: '2026-12-19', time: '19:00' });
    expect(wallClockIn(utc(2026, 12, 31, 16), 'Asia/Singapore')).toEqual({ date: '2027-01-01', time: '00:00' });
    expect(wallClockIn(utc(2027, 1, 1, 3), 'America/Los_Angeles')).toEqual({ date: '2026-12-31', time: '19:00' });
    // A leap day.
    expect(wallClockIn(utc(2028, 2, 28, 18), 'Asia/Singapore')).toEqual({ date: '2028-02-29', time: '02:00' });
  });

  it('writes midnight as 00:00, never 24:00', () => {
    expect(wallClockIn(utc(2026, 12, 5, 16), 'Asia/Singapore').time).toBe('00:00');
    expect(wallClockIn(utc(2026, 12, 5, 0), 'UTC')).toEqual({ date: '2026-12-05', time: '00:00' });
  });
});

describe('formatting a time of day', () => {
  it('writes a 12-hour clock with am and pm', () => {
    expect(formatClock('19:00')).toBe('7:00 pm');
    expect(formatClock('09:30')).toBe('9:30 am');
    expect(formatClock('00:05')).toBe('12:05 am');
    expect(formatClock('12:00')).toBe('12:00 pm');
    expect(formatClock('12:59')).toBe('12:59 pm');
    expect(formatClock('23:59')).toBe('11:59 pm');
    // The seconds a database may send are ignored.
    expect(formatClock('19:00:00')).toBe('7:00 pm');
  });

  it('writes a range, or just the start when there is no end', () => {
    expect(formatClockRange('14:00', '16:30')).toBe('2:00 pm to 4:30 pm');
    expect(formatClockRange('19:30', null)).toBe('7:30 pm');
  });

  it('isClockTime accepts HH:MM in 24 hours and nothing else', () => {
    for (const ok of ['00:00', '07:05', '19:00', '23:59', '19:00:00']) expect(isClockTime(ok), ok).toBe(true);
    for (const bad of ['24:00', '19:60', '7:00', '7pm', '', '19', null, undefined, 1900]) expect(isClockTime(bad), String(bad)).toBe(false);
  });
});

describe('naming a zone', () => {
  it('names it after its city', () => {
    expect(zoneLabel('Asia/Tokyo')).toBe('Tokyo time');
    expect(zoneLabel('Asia/Singapore')).toBe('Singapore time');
    expect(zoneLabel('America/New_York')).toBe('New York time');
    expect(zoneLabel('Asia/Ho_Chi_Minh')).toBe('Ho Chi Minh time');
    expect(zoneLabel('America/Argentina/Buenos_Aires')).toBe('Buenos Aires time');
    expect(zoneCity('Europe/London')).toBe('London');
  });

  it('keeps the name of a zone that has no city', () => {
    expect(zoneLabel('UTC')).toBe('UTC');
    expect(zoneCity('UTC')).toBeNull();
    expect(zoneLabel('Etc/GMT-8')).toBe('Etc/GMT-8');
    expect(zoneCity('Etc/GMT-8')).toBeNull();
  });
});

describe('the list of zones for a picker', () => {
  it('offers the common zones first, in their own order, then the rest alphabetically, each once', () => {
    const zones = timeZoneList();
    expect(zones.slice(0, COMMON_TIME_ZONES.length)).toEqual(COMMON_TIME_ZONES);
    expect(zones[0]).toBe('Asia/Singapore');
    expect(new Set(zones).size).toBe(zones.length);
    const rest = zones.slice(COMMON_TIME_ZONES.length);
    expect(rest).toEqual([...rest].sort());
    // Node and every current browser list the whole database.
    expect(zones).toContain('Europe/Berlin');
    expect(zones).toContain('America/Sao_Paulo');
    expect(zones.length).toBeGreaterThan(300);
    expect(zones.every(isTimeZone)).toBe(true);
  });

  it('always offers a zone that is already stored, once, even one this device does not know', () => {
    expect(timeZoneList(['Asia/Tokyo']).filter((z) => z === 'Asia/Tokyo')).toHaveLength(1);
    expect(timeZoneList(['Antarctica/Troll', null, undefined, ''])).toContain('Antarctica/Troll');
    expect(timeZoneList(['Future/New_City'])).toContain('Future/New_City');
  });

  it('labels an option with the city and the full name', () => {
    expect(timeZoneOptionLabel('Asia/Tokyo')).toBe('Tokyo (Asia/Tokyo)');
    expect(timeZoneOptionLabel('America/New_York')).toBe('New York (America/New_York)');
    expect(timeZoneOptionLabel('UTC')).toBe('UTC');
    expect(timeZoneOptions()[0]).toEqual({ value: 'Asia/Singapore', label: 'Singapore (Asia/Singapore)' });
  });
});

describe('sessionTimes and forYouLine: a session for a viewer somewhere else', () => {
  const evening = { date: '2026-12-19', start: '19:00', end: '21:30' };

  it('shows the place’s time, and the viewer’s as well when the zones differ', () => {
    const times = sessionTimes(evening, 'Asia/Tokyo', 'Asia/Singapore');
    expect(times.local).toBe('7:00 pm to 9:30 pm');
    expect(times.zoneLabel).toBe('Tokyo time');
    expect(times.startInstant).toBe(utc(2026, 12, 19, 10));
    expect(times.viewer).toEqual({ zone: 'Asia/Singapore', text: '6:00 pm to 8:30 pm', date: '2026-12-19', dateDiffers: false });
    expect(forYouLine(times)).toBe('That is 6:00 pm to 8:30 pm for you in Singapore.');
  });

  it('with no end time, gives one time each', () => {
    const times = sessionTimes({ ...evening, end: null }, 'Asia/Tokyo', 'Asia/Singapore');
    expect(times.local).toBe('7:00 pm');
    expect(forYouLine(times)).toBe('That is 6:00 pm for you in Singapore.');
  });

  it('adds nothing when the device is in the place’s own zone', () => {
    const times = sessionTimes(evening, 'Asia/Singapore', 'Asia/Singapore');
    expect(times.local).toBe('7:00 pm to 9:30 pm');
    expect(times.zoneLabel).toBe('Singapore time');
    expect(times.viewer).toBeNull();
    expect(forYouLine(times)).toBeNull();
  });

  it('adds nothing when the device is in another zone whose clock reads the same', () => {
    expect(forYouLine(sessionTimes(evening, 'Asia/Singapore', 'Asia/Kuala_Lumpur'))).toBeNull();
    expect(forYouLine(sessionTimes(evening, 'Asia/Tokyo', 'Asia/Seoul'))).toBeNull();
    // London and Lisbon agree all year; London and UTC only in winter.
    expect(forYouLine(sessionTimes(evening, 'Europe/London', 'UTC'))).toBeNull();
    expect(forYouLine(sessionTimes({ ...evening, date: '2026-07-18' }, 'Europe/London', 'UTC'))).toBe('That is 6:00 pm to 8:30 pm for you (UTC).');
  });

  it('says the date when the viewer’s date is a different one: the next day', () => {
    const times = sessionTimes({ date: '2026-12-19', start: '19:00', end: null }, 'America/New_York', 'Asia/Singapore');
    expect(times.viewer).toEqual({ zone: 'Asia/Singapore', text: '8:00 am', date: '2026-12-20', dateDiffers: true });
    expect(forYouLine(times)).toBe('That is 8:00 am on Sunday 20 December for you in Singapore.');
  });

  it('says the date when the viewer’s date is a different one: the day before', () => {
    const times = sessionTimes({ date: '2026-12-20', start: '00:30', end: '02:00' }, 'Asia/Tokyo', 'Asia/Singapore');
    expect(times.viewer).toEqual({ zone: 'Asia/Singapore', text: '11:30 pm to 1:00 am', date: '2026-12-19', dateDiffers: true });
    expect(forYouLine(times)).toBe('That is 11:30 pm to 1:00 am on Saturday 19 December for you in Singapore.');
  });

  it('rolls over a year end', () => {
    const times = sessionTimes({ date: '2026-12-31', start: '20:00', end: null }, 'America/Los_Angeles', 'Asia/Singapore');
    expect(forYouLine(times)).toBe('That is 12:00 pm on Friday 1 January for you in Singapore.');
  });

  it('handles a half-hour zone on either side', () => {
    expect(forYouLine(sessionTimes({ date: '2026-12-05', start: '18:00', end: '20:00' }, 'Asia/Kolkata', 'Asia/Singapore'))).toBe(
      'That is 8:30 pm to 10:30 pm for you in Singapore.',
    );
    expect(forYouLine(sessionTimes({ date: '2026-12-05', start: '19:00', end: null }, 'Asia/Singapore', 'Asia/Kolkata'))).toBe(
      'That is 4:30 pm for you in Kolkata.',
    );
  });

  it('follows daylight saving at the place: the same London evening is a different Singapore time in winter and summer', () => {
    expect(forYouLine(sessionTimes({ date: '2026-01-17', start: '19:00', end: null }, 'Europe/London', 'Asia/Singapore'))).toBe(
      'That is 3:00 am on Sunday 18 January for you in Singapore.',
    );
    expect(forYouLine(sessionTimes({ date: '2026-07-18', start: '19:00', end: null }, 'Europe/London', 'Asia/Singapore'))).toBe(
      'That is 2:00 am on Sunday 19 July for you in Singapore.',
    );
  });

  it('follows daylight saving for the viewer: New York sees a Singapore session an hour apart across its change', () => {
    const before = sessionTimes({ date: '2026-03-07', start: '20:00', end: null }, 'Asia/Singapore', 'America/New_York');
    const after = sessionTimes({ date: '2026-03-09', start: '20:00', end: null }, 'Asia/Singapore', 'America/New_York');
    expect(forYouLine(before)).toBe('That is 7:00 am for you in New York.');
    expect(forYouLine(after)).toBe('That is 8:00 am for you in New York.');
  });

  it('a session that spans the place’s clock change is converted end by end', () => {
    // New York, 1 November 2026: 00:30 is on summer time, 03:00 is on winter time.
    const times = sessionTimes({ date: '2026-11-01', start: '00:30', end: '03:00' }, 'America/New_York', 'UTC');
    expect(times.viewer?.text).toBe('4:30 am to 8:00 am');
  });

  it('treats a zone this device does not know as the default instead of failing', () => {
    const times = sessionTimes(evening, 'Nowhere/Special', 'Asia/Tokyo');
    expect(times.zone).toBe('Asia/Singapore');
    expect(forYouLine(times)).toBe('That is 8:00 pm to 10:30 pm for you in Tokyo.');
    expect(sessionTimes(evening, 'Asia/Tokyo', 'Not/A_Zone').viewer?.zone).toBe('Asia/Singapore');
  });
});

describe('describeSessionTime', () => {
  it('describes a timed session for a viewer elsewhere', () => {
    expect(describeSessionTime({ session_date: '2026-12-19', start_time: '19:00', end_time: null }, 'Asia/Tokyo', 'Asia/Singapore')).toEqual({
      time: '7:00 pm',
      timed: true,
      zoneLabel: 'Tokyo time',
      forYou: 'That is 6:00 pm for you in Singapore.',
    });
  });

  it('describes a timed session for a viewer in the same zone with no second line', () => {
    expect(describeSessionTime({ session_date: '2026-12-05', start_time: '14:00', end_time: '16:30' }, 'Asia/Singapore', 'Asia/Singapore')).toEqual({
      time: '2:00 pm to 4:30 pm',
      timed: true,
      zoneLabel: 'Singapore time',
      forYou: null,
    });
  });

  it('a session with just the day has no time to convert, wherever the viewer is', () => {
    const when = describeSessionTime({ session_date: '2026-12-19', start_time: null, end_time: null }, 'Asia/Tokyo', 'America/New_York');
    expect(when).toEqual({ time: TIME_TO_BE_DECIDED, timed: false, zoneLabel: 'Tokyo time', forYou: null });
    expect(TIME_TO_BE_DECIDED).toBe('Time to be decided');
  });

  it('accepts times with seconds, as a database sends them', () => {
    expect(describeSessionTime({ session_date: '2026-12-19', start_time: '19:00:00', end_time: '21:30:00' }, 'Asia/Tokyo', 'Asia/Singapore').time).toBe(
      '7:00 pm to 9:30 pm',
    );
  });
});
