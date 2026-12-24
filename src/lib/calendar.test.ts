import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  OUTSIDE,
  agoLabel,
  climberKey,
  climbsByDay,
  columnName,
  groupPasses,
  dayLabel,
  defaultSelectedDay,
  dotsFor,
  gymsClimbed,
  lastClimbed,
  lastClimbedLabel,
  monthGrid,
  shiftMonth,
  usesClimbedBy,
  visitGrid,
  visitLabel,
  type CalendarUse,
  type PlaceVisits,
} from './calendar';
import { WEEKDAYS, addMonths, daysInMonth, formatLongDate, monthStart, sameMonth, weekdayIndex } from './dates';

let seq = 0;
/** A made-up use. Each one is logged a second after the one before. */
function use(used_on: string, gym_id: string, used_by_id: string | null, pass_count = 1, outlet_id: string | null = null): CalendarUse {
  seq += 1;
  return { id: `u${seq}`, gym_id, outlet_id, used_by_id, used_on, pass_count, created_at: `2026-01-01T00:00:${String(seq).padStart(2, '0')}Z` };
}

afterEach(() => {
  seq = 0;
  vi.unstubAllEnvs();
});

describe('date helpers for the calendar', () => {
  it('names the weekday of a date, Monday first', () => {
    expect(WEEKDAYS[0]).toBe('Monday');
    expect(weekdayIndex('2026-11-17')).toBe(1); // a Tuesday
    expect(weekdayIndex('2026-11-01')).toBe(6); // a Sunday
    expect(weekdayIndex('2026-11-30')).toBe(0); // a Monday
    expect(weekdayIndex('2028-02-29')).toBe(1);
    expect(weekdayIndex('2000-01-01')).toBe(5); // a Saturday
  });

  it('knows how long each month is, leap years included', () => {
    expect(daysInMonth('2027-02-10')).toBe(28);
    expect(daysInMonth('2028-02-10')).toBe(29);
    expect(daysInMonth('2100-02-01')).toBe(28);
    expect(daysInMonth('2000-02-01')).toBe(29);
    expect(daysInMonth('2026-11-30')).toBe(30);
    expect(daysInMonth('2026-12-01')).toBe(31);
  });

  it('finds the start of a month and steps between months', () => {
    expect(monthStart('2026-11-17')).toBe('2026-11-01');
    expect(addMonths('2026-11-17', 1)).toBe('2026-12-01');
    expect(addMonths('2026-12-31', 1)).toBe('2027-01-01');
    expect(addMonths('2027-01-15', -1)).toBe('2026-12-01');
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-01');
    expect(addMonths('2026-03-10', -14)).toBe('2025-01-01');
    expect(addMonths('2026-03-10', 0)).toBe('2026-03-01');
    expect(shiftMonth('2026-12-01', 1)).toBe('2027-01-01');
    expect(shiftMonth('2027-01-01', -1)).toBe('2026-12-01');
    expect(sameMonth('2026-11-01', '2026-11-30')).toBe(true);
    expect(sameMonth('2026-11-30', '2026-12-01')).toBe(false);
    expect(sameMonth('2026-11-30', '2027-11-30')).toBe(false);
  });

  it('writes a date out in full', () => {
    expect(formatLongDate('2026-11-17')).toBe('Tuesday 17 November');
    expect(formatLongDate('2026-12-05')).toBe('Saturday 5 December');
    expect(formatLongDate('2027-01-01')).toBe('Friday 1 January');
  });
});

describe('monthGrid', () => {
  const dates = (month: string) => monthGrid(month).map((week) => week.map((d) => d.date));
  const inMonth = (month: string) => monthGrid(month).flat().filter((d) => d.inMonth);

  it('starts every week on Monday and always has whole weeks', () => {
    for (const month of ['2026-11-01', '2026-12-01', '2027-02-01', '2028-02-01', '2027-01-01', '2026-06-01', '2026-08-01']) {
      const weeks = monthGrid(month);
      for (const week of weeks) {
        expect(week).toHaveLength(7);
        expect(week.map((d) => weekdayIndex(d.date))).toEqual([0, 1, 2, 3, 4, 5, 6]);
      }
      // Consecutive days, with no gap or repeat.
      const flat = weeks.flat().map((d) => d.date);
      expect(new Set(flat).size).toBe(flat.length);
      expect([...flat].sort()).toEqual(flat);
    }
  });

  it('fills the first week with the end of the month before (30 days, starting on a Sunday)', () => {
    const weeks = dates('2026-11-17');
    expect(weeks).toHaveLength(6);
    expect(weeks[0]).toEqual(['2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01']);
    expect(weeks[5]).toEqual(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
    expect(inMonth('2026-11-17')).toHaveLength(30);
  });

  it('lays out a 31-day month that starts on a Tuesday in five weeks', () => {
    const weeks = dates('2026-12-01');
    expect(weeks).toHaveLength(5);
    expect(weeks[0][0]).toBe('2026-11-30');
    expect(weeks[0][1]).toBe('2026-12-01');
    expect(weeks[4]).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
    expect(inMonth('2026-12-01')).toHaveLength(31);
  });

  it('needs only four weeks for a 28-day February that starts on a Monday', () => {
    const weeks = monthGrid('2027-02-01');
    expect(weeks).toHaveLength(4);
    expect(weeks.flat().every((d) => d.inMonth)).toBe(true);
    expect(weeks[0][0]).toMatchObject({ date: '2027-02-01', day: 1 });
    expect(weeks[3][6]).toMatchObject({ date: '2027-02-28', day: 28 });
  });

  it('includes 29 February in a leap year', () => {
    const days = inMonth('2028-02-01');
    expect(days).toHaveLength(29);
    expect(days.at(-1)).toMatchObject({ date: '2028-02-29', day: 29 });
    expect(dates('2028-02-01')[0][0]).toBe('2028-01-31');
    expect(dates('2028-02-01').at(-1)!.at(-1)).toBe('2028-03-05');
  });

  it('crosses a year boundary in both directions', () => {
    const january = monthGrid('2027-01-10');
    expect(january[0].map((d) => d.date)).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
    expect(january[0].map((d) => d.inMonth)).toEqual([false, false, false, false, true, true, true]);
    expect(january.flat().filter((d) => d.inMonth)).toHaveLength(31);
    const december = monthGrid('2027-12-01').flat();
    expect(december.at(-1)).toMatchObject({ date: '2028-01-02', inMonth: false, day: 2 });
  });

  it('has the right number of days for every month of a leap and a common year', () => {
    const lengths = (year: number) => Array.from({ length: 12 }, (_, m) => inMonth(`${year}-${String(m + 1).padStart(2, '0')}-01`).length);
    expect(lengths(2027)).toEqual([31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);
    expect(lengths(2028)).toEqual([31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);
  });

  it('gives the same grid whatever day of the month it is asked for', () => {
    expect(monthGrid('2026-11-30')).toEqual(monthGrid('2026-11-01'));
  });

  it.each([
    ['Pacific/Kiritimati', -840],
    ['Pacific/Pago_Pago', 660],
    ['Asia/Singapore', -480],
    ['America/New_York', 300],
  ])('does not shift days in the %s time zone', (zone, minutesBehindUtc) => {
    vi.stubEnv('TZ', zone);
    // The device really is in that zone for this test.
    expect(new Date(2026, 10, 17, 12).getTimezoneOffset()).toBe(minutesBehindUtc);
    expect(weekdayIndex('2026-11-17')).toBe(1);
    expect(formatLongDate('2026-11-17')).toBe('Tuesday 17 November');
    expect(monthGrid('2026-11-01')[0][6]).toMatchObject({ date: '2026-11-01', day: 1, inMonth: true });
    const days = climbsByDay([use('2026-11-17', 'bm', 'pw')]);
    expect([...days.keys()]).toEqual(['2026-11-17']);
    expect(lastClimbed([use('2026-11-17', 'bm', 'pw')], '2026-12-03')[0].daysAgo).toBe(16);
  });
});

describe('climbsByDay', () => {
  it('groups uses by day, then by gym and outlet', () => {
    const days = climbsByDay([
      use('2026-11-17', 'bm', 'pw', 4, 'bugis'),
      use('2026-11-15', 'climba', 'cs'),
      use('2026-11-17', 'climba', 'cs', 2),
      use('2026-11-17', 'bm', 'cs', 1, 'downtown'),
    ]);
    expect([...days.keys()].sort()).toEqual(['2026-11-15', '2026-11-17']);
    expect(days.get('2026-11-17')).toEqual([
      { date: '2026-11-17', gymId: 'bm', outletId: 'bugis', climbers: [{ memberId: 'pw', passes: 4 }], passes: 4, useIds: ['u1'] },
      { date: '2026-11-17', gymId: 'climba', outletId: null, climbers: [{ memberId: 'cs', passes: 2 }], passes: 2, useIds: ['u3'] },
      { date: '2026-11-17', gymId: 'bm', outletId: 'downtown', climbers: [{ memberId: 'cs', passes: 1 }], passes: 1, useIds: ['u4'] },
    ]);
    expect(days.get('2026-11-16')).toBeUndefined();
  });

  it('lists several people at one gym, adding up the passes of someone logged twice', () => {
    const [climb] = climbsByDay([
      use('2026-11-17', 'bm', 'pw', 2),
      use('2026-11-17', 'bm', 'cs', 1),
      use('2026-11-17', 'bm', 'pw', 1),
    ]).get('2026-11-17')!;
    expect(climb.climbers).toEqual([
      { memberId: 'pw', passes: 3 },
      { memberId: 'cs', passes: 1 },
    ]);
    expect(climb.passes).toBe(4);
    expect(climb.useIds).toEqual(['u1', 'u2', 'u3']);
  });

  it('counts a use by someone outside the group, kept apart from members', () => {
    const [climb] = climbsByDay([use('2026-11-17', 'bm', null, 2), use('2026-11-17', 'bm', 'pw')]).get('2026-11-17')!;
    expect(climb.climbers).toEqual([
      { memberId: null, passes: 2 },
      { memberId: 'pw', passes: 1 },
    ]);
  });

  it('treats "no outlet" as its own place, apart from a named outlet', () => {
    const climbs = climbsByDay([use('2026-11-17', 'bm', 'pw', 1, null), use('2026-11-17', 'bm', 'pw', 1, 'bugis')]).get('2026-11-17')!;
    expect(climbs.map((c) => c.outletId)).toEqual([null, 'bugis']);
    expect(gymsClimbed(climbs)).toEqual(['bm']);
  });

  it('orders by when entries were logged, not by the order rows arrive in', () => {
    const first = use('2026-11-17', 'bm', 'pw');
    const second = use('2026-11-17', 'climba', 'pw');
    expect(gymsClimbed(climbsByDay([second, first]).get('2026-11-17'))).toEqual(['bm', 'climba']);
  });

  it('has nothing for no uses', () => {
    expect(climbsByDay([]).size).toBe(0);
    expect(gymsClimbed(undefined)).toEqual([]);
  });
});

describe('the people filter', () => {
  const uses = [use('2026-11-17', 'bm', 'pw'), use('2026-11-17', 'climba', 'cs'), use('2026-11-15', 'bp', null), use('2026-11-13', 'bm', 'cs')];
  const only = (...climbers: string[]) => new Set(climbers);

  it('keeps every use, outside climbers included, when there is no selection', () => {
    expect(usesClimbedBy(uses)).toEqual(uses);
    expect(usesClimbedBy(uses, undefined)).not.toBe(uses);
  });

  it('keeps only the days and gyms one selected member climbed', () => {
    const days = climbsByDay(usesClimbedBy(uses, only('cs')));
    expect([...days.keys()].sort()).toEqual(['2026-11-13', '2026-11-17']);
    expect(gymsClimbed(days.get('2026-11-17'))).toEqual(['climba']);
    expect(lastClimbed(usesClimbedBy(uses, only('cs')), '2026-12-03').map((l) => l.gymId)).toEqual(['climba', 'bm']);
  });

  it('keeps the uses of every selected member, in the order given', () => {
    expect(usesClimbedBy(uses, only('cs', 'pw')).map((u) => u.id)).toEqual(['u1', 'u2', 'u4']);
    expect(gymsClimbed(climbsByDay(usesClimbedBy(uses, only('cs', 'pw'))).get('2026-11-17'))).toEqual(['bm', 'climba']);
  });

  it('keeps uses by someone outside the group only when OUTSIDE is selected', () => {
    expect(climberKey(null)).toBe(OUTSIDE);
    expect(climberKey('pw')).toBe('pw');
    expect(usesClimbedBy(uses, only(OUTSIDE)).map((u) => u.gym_id)).toEqual(['bp']);
    expect(usesClimbedBy(uses, only('pw', OUTSIDE)).map((u) => u.gym_id)).toEqual(['bm', 'bp']);
    expect(usesClimbedBy(uses, only('pw', 'cs')).some((u) => u.used_by_id === null)).toBe(false);
  });

  it('goes by who climbed, not whose pass it was', () => {
    const lent = { ...use('2026-11-17', 'bm', 'cs'), owner_id: 'pw' };
    expect(usesClimbedBy([lent], only('pw'))).toEqual([]);
    expect(usesClimbedBy([lent], only('cs'))).toEqual([lent]);
  });

  it('leaves nothing for a member who never climbed, or when nobody is selected', () => {
    expect(usesClimbedBy(uses, only('nobody'))).toEqual([]);
    expect(usesClimbedBy(uses, only())).toEqual([]);
  });
});

describe('a visit on a pass from outside the group', () => {
  const today = '2026-12-03';
  const logged = use;
  const outsidePass = (used_on: string, gym: string, climber: string, passes = 1): CalendarUse => ({ ...logged(used_on, gym, climber, passes), owner_id: null });

  it('takes no group passes, whatever its pass count says', () => {
    expect(groupPasses({ owner_id: null, pass_count: 3 })).toBe(0);
    expect(groupPasses({ owner_id: 'pw', pass_count: 3 })).toBe(3);
    // A use from before owners could be empty has no owner field at all: a group pass.
    expect(groupPasses({ pass_count: 2 })).toBe(2);
  });

  it('is a day climbed, with no passes against the climber', () => {
    const days = climbsByDay([outsidePass('2026-11-17', 'bm', 'pw'), { ...use('2026-11-17', 'bm', 'cs', 2), owner_id: 'pw' }]);
    const [climb] = days.get('2026-11-17')!;
    expect(climb.climbers).toEqual([
      { memberId: 'pw', passes: 0 },
      { memberId: 'cs', passes: 2 },
    ]);
    expect(climb.passes).toBe(2);
  });

  it('adds nothing to a climber who also used a group pass that day', () => {
    const [climb] = climbsByDay([{ ...use('2026-11-17', 'bm', 'pw', 1), owner_id: 'cs' }, outsidePass('2026-11-17', 'bm', 'pw')]).get('2026-11-17')!;
    expect(climb.climbers).toEqual([{ memberId: 'pw', passes: 1 }]);
  });

  it('counts for "Last climbed" like any other visit', () => {
    const uses = [use('2026-11-10', 'bm', 'pw'), outsidePass('2026-11-17', 'bm', 'cs'), outsidePass('2026-11-20', 'bp', 'pw')];
    expect(visitGrid(uses, ['pw', 'cs'], today).map((r) => [r.gymId, r.date, ...r.cells.map((c) => c.there)])).toEqual([
      ['bp', '2026-11-20', true, false],
      ['bm', '2026-11-17', false, true],
    ]);
  });
});

describe('visitGrid: who was at each place’s latest climb', () => {
  const today = '2026-12-03';
  const ticks = (rows: PlaceVisits[]) => rows.map((r) => [r.gymId, r.outletId, r.date, ...r.cells.map((c) => c.there)]);

  it('marks who climbed on the place’s latest day, and nobody for earlier days', () => {
    const uses = [
      use('2026-11-04', 'bm', 'pw'),
      use('2026-11-13', 'bm', 'pw'),
      use('2026-11-17', 'bm', 'pw'),
      use('2026-11-13', 'bm', 'cs'),
      use('2026-10-21', 'bp', 'cs'),
    ];
    expect(visitGrid(uses, ['pw', 'cs'], today)).toEqual([
      {
        gymId: 'bm',
        outletId: null,
        date: '2026-11-17',
        daysAgo: 16,
        cells: [
          { climber: 'pw', there: true },
          { climber: 'cs', there: false },
        ],
      },
      {
        gymId: 'bp',
        outletId: null,
        date: '2026-10-21',
        daysAgo: 43,
        cells: [
          { climber: 'pw', there: false },
          { climber: 'cs', there: true },
        ],
      },
    ]);
  });

  it('marks everyone who was there that day, however many uses or passes it took', () => {
    const uses = [use('2026-11-17', 'bm', 'pw'), use('2026-11-17', 'bm', 'pw', 3), use('2026-11-17', 'bm', 'cs', 5), use('2026-11-10', 'bm', 'ky')];
    expect(ticks(visitGrid(uses, ['pw', 'cs', 'ky'], today))).toEqual([['bm', null, '2026-11-17', true, true, false]]);
  });

  it('ignores uses dated after today, for the ticks, the date and the row itself', () => {
    const uses = [use('2026-12-01', 'bm', 'pw'), use('2026-12-04', 'bm', 'pw'), use('2026-12-10', 'bp', 'pw'), use(today, 'bm', 'cs')];
    expect(ticks(visitGrid(uses, ['pw', 'cs'], today))).toEqual([['bm', null, today, false, true]]);
  });

  it('gives each outlet its own row and latest day, and uses with no outlet a row of their own', () => {
    const uses = [
      use('2026-11-04', 'bm', 'pw', 1, 'rochor'),
      use('2026-11-13', 'bm', 'pw', 1, 'bugis'),
      use('2026-11-17', 'bm', 'cs', 1, 'bugis'),
      use('2026-11-10', 'bm', 'pw'),
      use('2026-11-10', 'bm', 'pw', 1, 'bugis'),
    ];
    expect(ticks(visitGrid(uses, ['pw', 'cs'], today))).toEqual([
      ['bm', 'bugis', '2026-11-17', false, true],
      ['bm', null, '2026-11-10', true, false],
      ['bm', 'rochor', '2026-11-04', true, false],
    ]);
  });

  it('does not confuse the same outlet id under two gyms, or the same day at two places', () => {
    const uses = [use('2026-11-17', 'bm', 'pw', 1, 'ts'), use('2026-11-17', 'bp', 'cs', 1, 'ts'), use('2026-11-09', 'bp', 'pw', 1, 'ts')];
    expect(ticks(visitGrid(uses, ['pw', 'cs'], today))).toEqual([
      ['bm', 'ts', '2026-11-17', true, false],
      ['bp', 'ts', '2026-11-17', false, true],
    ]);
  });

  it('marks someone outside the group in a column of their own when selected', () => {
    const uses = [use('2026-11-17', 'bm', null, 2), use('2026-11-16', 'bm', null), use('2026-11-10', 'bm', 'pw'), use('2026-11-01', 'bp', null)];
    expect(visitGrid(uses, ['pw', OUTSIDE], today).map((r) => [r.gymId, r.date, ...r.cells.map((c) => `${c.climber || 'outside'}=${c.there}`)])).toEqual([
      ['bm', '2026-11-17', 'pw=false', 'outside=true'],
      ['bp', '2026-11-01', 'pw=false', 'outside=true'],
    ]);
    // Without that column, their climbing does not count and their place is not listed.
    expect(visitGrid(uses, ['pw'], today)).toEqual([{ gymId: 'bm', outletId: null, date: '2026-11-10', daysAgo: 23, cells: [{ climber: 'pw', there: true }] }]);
  });

  it('takes the latest day among the selected climbers, so every row has someone ticked', () => {
    const uses = [use('2026-11-20', 'bm', 'cs'), use('2026-11-10', 'bm', 'pw'), use('2026-11-10', 'bm', 'ky'), use('2026-11-01', 'bm', 'ky')];
    expect(ticks(visitGrid(uses, ['pw', 'cs', 'ky'], today))).toEqual([['bm', null, '2026-11-20', false, true, false]]);
    // Without cs, the latest day is the 10th, when both pw and ky were there.
    expect(ticks(visitGrid(uses, ['pw', 'ky'], today))).toEqual([['bm', null, '2026-11-10', true, true]]);
    expect(ticks(visitGrid(uses, ['ky'], today))).toEqual([['bm', null, '2026-11-10', true]]);
    for (const picked of [['pw', 'cs', 'ky'], ['pw', 'ky'], ['cs'], ['ky', OUTSIDE]]) {
      expect(visitGrid(uses, picked, today).every((row) => row.cells.some((c) => c.there))).toBe(true);
    }
  });

  it('orders rows by the selected climbers’ latest day, most recent first, then as logged', () => {
    const uses = [use('2026-10-01', 'bp', 'pw'), use('2026-11-17', 'climba', 'cs'), use('2026-11-10', 'bm', 'pw'), use('2026-11-10', 'bplus', 'pw'), use('2026-11-20', 'bp', 'cs')];
    expect(visitGrid(uses, ['pw', 'cs'], today).map((r) => r.gymId)).toEqual(['bp', 'climba', 'bm', 'bplus']);
    // On their own, pw last climbed bp in October, so it drops to the bottom.
    expect(visitGrid(uses, ['pw'], today).map((r) => [r.gymId, r.date])).toEqual([
      ['bm', '2026-11-10'],
      ['bplus', '2026-11-10'],
      ['bp', '2026-10-01'],
    ]);
  });

  it('follows the selection: columns in the order given, rows only for places a selected climber has been', () => {
    const uses = [use('2026-11-17', 'bm', 'pw'), use('2026-11-13', 'bp', 'cs'), use('2026-11-10', 'climba', 'ky')];
    expect(ticks(visitGrid(uses, ['cs', 'pw'], today))).toEqual([
      ['bm', null, '2026-11-17', false, true],
      ['bp', null, '2026-11-13', true, false],
    ]);
    expect(ticks(visitGrid(uses, ['ky'], today))).toEqual([['climba', null, '2026-11-10', true]]);
    expect(ticks(visitGrid(uses, ['pw', 'cs', 'ky', 'new'], today))).toEqual([
      ['bm', null, '2026-11-17', true, false, false, false],
      ['bp', null, '2026-11-13', false, true, false, false],
      ['climba', null, '2026-11-10', false, false, true, false],
    ]);
  });

  it('has no rows for no uses, nobody selected, or people who never climbed', () => {
    expect(visitGrid([], ['pw'], today)).toEqual([]);
    expect(visitGrid([], [], today)).toEqual([]);
    expect(visitGrid([use('2026-11-17', 'bm', 'pw')], [], today)).toEqual([]);
    expect(visitGrid([use('2026-11-17', 'bm', 'pw')], ['cs'], today)).toEqual([]);
  });

  it('does not depend on the order the rows arrive in', () => {
    const a = use('2026-11-17', 'bm', 'pw');
    const b = use('2026-11-17', 'climba', 'pw');
    const c = use('2026-11-10', 'bm', 'pw');
    expect(visitGrid([c, b, a], ['pw'], today)).toEqual(visitGrid([a, b, c], ['pw'], today));
  });

  it('words a cell in full', () => {
    expect(visitLabel('PW', true, '2026-11-17', today)).toBe('PW: climbed 17 Nov');
    expect(visitLabel('PW', true, today, today)).toBe('PW: climbed 3 Dec');
    expect(visitLabel('PW', false, '2025-12-03', today)).toBe('PW: not there 3 Dec 2025');
    expect(visitLabel('Outside the group', false, '2026-11-17', today)).toBe('Outside the group: not there 17 Nov');
  });

  it('shortens a long name to head a column', () => {
    expect(columnName('Ana')).toBe('Ana');
    expect(columnName('Benedict')).toBe('Benedict');
    expect(columnName('Mei Ling Tan')).toBe('Mei');
    expect(columnName('Outside the group')).toBe('Outside');
    expect(columnName('Alexandria')).toBe('Alexand…');
    expect(columnName('Bartholomew Jones')).toBe('Barthol…');
    expect(columnName('  Cho  ')).toBe('Cho');
  });
});

describe('dots under a day', () => {
  it('shows every gym when they fit', () => {
    expect(dotsFor([])).toEqual({ shown: [], more: 0 });
    expect(dotsFor(['a'])).toEqual({ shown: ['a'], more: 0 });
    expect(dotsFor(['a', 'b', 'c'])).toEqual({ shown: ['a', 'b', 'c'], more: 0 });
  });

  it('shows the first two and "+N" when there are more than three', () => {
    expect(dotsFor(['a', 'b', 'c', 'd'])).toEqual({ shown: ['a', 'b'], more: 2 });
    expect(dotsFor(['a', 'b', 'c', 'd', 'e', 'f'])).toEqual({ shown: ['a', 'b'], more: 4 });
    expect(dotsFor(['a', 'b'], 1)).toEqual({ shown: ['a'], more: 1 });
  });
});

describe('dayLabel', () => {
  it('says the date and what happened', () => {
    expect(dayLabel('2026-11-17', ['BM'], '2026-12-03')).toBe('Tuesday 17 November, climbed at BM');
    expect(dayLabel('2026-11-17', ['BM', 'Climba'], '2026-12-03')).toBe('Tuesday 17 November, climbed at BM and Climba');
    expect(dayLabel('2026-11-17', ['BM', 'Climba', 'BP'], '2026-12-03')).toBe('Tuesday 17 November, climbed at BM, Climba and BP');
    expect(dayLabel('2026-11-18', [], '2026-12-03')).toBe('Wednesday 18 November, no climbing logged');
  });

  it('says which day is today', () => {
    expect(dayLabel('2026-12-03', [], '2026-12-03')).toBe('Thursday 3 December, today, no climbing logged');
    expect(dayLabel('2026-12-03', ['BM'], '2026-12-03')).toBe('Thursday 3 December, today, climbed at BM');
  });
});

describe('defaultSelectedDay', () => {
  const climbed = ['2026-11-04', '2026-11-17', '2026-11-13', '2026-10-21', '2026-12-01'];

  it('is today in the current month, climbed or not', () => {
    expect(defaultSelectedDay('2026-12-01', '2026-12-03', climbed)).toBe('2026-12-03');
    expect(defaultSelectedDay('2026-12-01', '2026-12-03', [])).toBe('2026-12-03');
  });

  it('is the latest climbed day of another month', () => {
    expect(defaultSelectedDay('2026-11-01', '2026-12-03', climbed)).toBe('2026-11-17');
    expect(defaultSelectedDay('2026-10-01', '2026-12-03', climbed)).toBe('2026-10-21');
  });

  it('is nothing in another month with no climbing', () => {
    expect(defaultSelectedDay('2026-09-01', '2026-12-03', climbed)).toBeNull();
    expect(defaultSelectedDay('2027-11-01', '2026-12-03', climbed)).toBeNull();
  });
});

describe('lastClimbed', () => {
  const today = '2026-12-03';

  it('gives each gym its latest day, most recent first, with whole days since', () => {
    const uses = [
      use('2026-10-17', 'bplus', 'pw'),
      use('2026-11-04', 'bm', 'pw'),
      use('2026-11-17', 'bm', 'pw'),
      use('2026-11-13', 'bm', 'cs'),
      use('2026-10-21', 'bp', 'cs'),
      use('2026-11-15', 'climba', null),
    ];
    expect(lastClimbed(uses, today)).toEqual([
      { gymId: 'bm', outletId: null, date: '2026-11-17', daysAgo: 16 },
      { gymId: 'climba', outletId: null, date: '2026-11-15', daysAgo: 18 },
      { gymId: 'bp', outletId: null, date: '2026-10-21', daysAgo: 43 },
      { gymId: 'bplus', outletId: null, date: '2026-10-17', daysAgo: 47 },
    ]);
  });

  it('gives each outlet of a gym its own latest day, and keeps uses with no outlet apart', () => {
    const uses = [
      use('2026-11-04', 'bm', 'pw', 1, 'rochor'),
      use('2026-11-13', 'bm', 'pw', 1, 'bugis'),
      use('2026-11-17', 'bm', 'cs', 1, 'bugis'),
      use('2026-11-10', 'bm', 'pw'),
      use('2026-11-15', 'climba', 'cs', 1, 'shenton'),
    ];
    expect(lastClimbed(uses, today)).toEqual([
      { gymId: 'bm', outletId: 'bugis', date: '2026-11-17', daysAgo: 16 },
      { gymId: 'climba', outletId: 'shenton', date: '2026-11-15', daysAgo: 18 },
      { gymId: 'bm', outletId: null, date: '2026-11-10', daysAgo: 23 },
      { gymId: 'bm', outletId: 'rochor', date: '2026-11-04', daysAgo: 29 },
    ]);
  });

  it('does not confuse the same outlet id under two gyms', () => {
    const uses = [use('2026-11-17', 'bm', 'pw', 1, 'ts'), use('2026-11-10', 'bp', 'pw', 1, 'ts')];
    expect(lastClimbed(uses, today).map((l) => [l.gymId, l.outletId, l.date])).toEqual([
      ['bm', 'ts', '2026-11-17'],
      ['bp', 'ts', '2026-11-10'],
    ]);
  });

  it('counts today as 0 and yesterday as 1, across a month and a year end', () => {
    expect(lastClimbed([use(today, 'bm', 'pw')], today)[0].daysAgo).toBe(0);
    expect(lastClimbed([use('2026-11-30', 'bm', 'pw')], '2026-12-01')[0].daysAgo).toBe(1);
    expect(lastClimbed([use('2026-12-31', 'bm', 'pw')], '2027-01-01')[0].daysAgo).toBe(1);
    expect(lastClimbed([use('2028-02-28', 'bm', 'pw')], '2028-03-01')[0].daysAgo).toBe(2);
    expect(lastClimbed([use('2025-12-03', 'bm', 'pw')], today)[0].daysAgo).toBe(365);
  });

  it('leaves out gyms never climbed and uses dated after today', () => {
    expect(lastClimbed([], today)).toEqual([]);
    expect(lastClimbed([use('2026-12-04', 'bm', 'pw')], today)).toEqual([]);
    expect(lastClimbed([use('2026-12-04', 'bm', 'pw'), use('2026-12-01', 'bm', 'pw')], today)).toEqual([{ gymId: 'bm', outletId: null, date: '2026-12-01', daysAgo: 2 }]);
  });

  it('keeps gyms climbed on the same day in the order they were logged', () => {
    expect(lastClimbed([use(today, 'climba', 'pw'), use(today, 'bm', 'pw')], today).map((l) => l.gymId)).toEqual(['climba', 'bm']);
  });

  it('words how long ago it was', () => {
    expect(agoLabel(0)).toBe('today');
    expect(agoLabel(1)).toBe('yesterday');
    expect(agoLabel(2)).toBe('2 days ago');
    expect(agoLabel(16)).toBe('16 days ago');
    expect(lastClimbedLabel({ gymId: 'bm', outletId: null, date: '2026-11-17', daysAgo: 16 }, today)).toBe('17 Nov · 16 days ago');
    expect(lastClimbedLabel({ gymId: 'bm', outletId: null, date: today, daysAgo: 0 }, today)).toBe('3 Dec · today');
    expect(lastClimbedLabel({ gymId: 'bm', outletId: null, date: '2026-12-02', daysAgo: 1 }, today)).toBe('2 Dec · yesterday');
    expect(lastClimbedLabel({ gymId: 'bm', outletId: null, date: '2025-12-03', daysAgo: 365 }, today)).toBe('3 Dec 2025 · 365 days ago');
  });
});
