import { describe, expect, it } from 'vitest';
import type { GroupData } from '../core/ledger';
import { buildCsv, buildSessionsCsv } from './csv';
import { formatDate, formatDayMonth, isISODate, monthLabel, plural, todayISO } from './dates';
import { amountToInput, currencySymbol, formatMoney, parseMoney } from './money';

// The Singapore-dollar behaviour, which must stay exactly as it was before
// other currencies existed. Other currencies are covered in currencies.test.ts.
const formatCents = (cents: number, currency = 'SGD') => formatMoney(cents, currency);
const centsToInput = (cents: number) => amountToInput(cents, 'SGD');
const parseMoneyToCents = (input: string): number | null => {
  const parsed = parseMoney(input, 'SGD');
  return parsed.ok ? parsed.amount : null;
};

describe('formatCents', () => {
  it('formats cents as Singapore dollars', () => {
    expect(formatCents(1745)).toBe('S$17.45');
    expect(formatCents(0)).toBe('S$0.00');
    expect(formatCents(5)).toBe('S$0.05');
    expect(formatCents(20000)).toBe('S$200.00');
    expect(formatCents(123456789)).toBe('S$1,234,567.89');
  });

  it('rounds fractional cents for display', () => {
    expect(formatCents(1000 / 3)).toBe('S$3.33');
    expect(formatCents(2000 / 3)).toBe('S$6.67');
    expect(formatCents(0.4)).toBe('S$0.00');
  });

  it('marks negative amounts, but never shows a negative zero', () => {
    expect(formatCents(-250)).toBe('−S$2.50');
    expect(formatCents(-0.2)).toBe('S$0.00');
  });

  it('falls back to the currency code for a currency the app does not list', () => {
    expect(currencySymbol('SGD')).toBe('S$');
    expect(formatCents(1000, 'XTS')).toBe('XTS 10.00');
  });
});

describe('parseMoneyToCents', () => {
  it('parses whole and decimal amounts exactly', () => {
    expect(parseMoneyToCents('200')).toBe(20000);
    expect(parseMoneyToCents('17.45')).toBe(1745);
    expect(parseMoneyToCents('17.4')).toBe(1740);
    expect(parseMoneyToCents('0.05')).toBe(5);
    expect(parseMoneyToCents('0')).toBe(0);
    // Amounts that are not exact in binary floating point.
    expect(parseMoneyToCents('1.15')).toBe(115);
    expect(parseMoneyToCents('19.99')).toBe(1999);
    expect(parseMoneyToCents('1005.10')).toBe(100510);
  });

  it('ignores spaces, thousands separators and a leading dollar sign', () => {
    expect(parseMoneyToCents('  174.50 ')).toBe(17450);
    expect(parseMoneyToCents('1,234.50')).toBe(123450);
    expect(parseMoneyToCents('S$20')).toBe(2000);
    expect(parseMoneyToCents('$20.5')).toBe(2050);
  });

  it('rejects anything that is not a plain non-negative amount', () => {
    for (const bad of ['', ' ', 'abc', '12.345', '-5', '1.2.3', '.5', '5.', '1e3', '12 dollars']) {
      expect(parseMoneyToCents(bad), bad).toBeNull();
    }
  });

  it('round-trips with centsToInput', () => {
    expect(centsToInput(17450)).toBe('174.50');
    expect(centsToInput(5)).toBe('0.05');
    for (const cents of [0, 1, 99, 100, 1745, 20000, 999999]) {
      expect(parseMoneyToCents(centsToInput(cents))).toBe(cents);
    }
  });
});

describe('date helpers', () => {
  it('formats dates the way the screens show them', () => {
    expect(formatDate('2027-02-02')).toBe('2 Feb 2027');
    expect(formatDayMonth('2026-11-17')).toBe('17 Nov');
    expect(monthLabel('2026-11-17')).toBe('November 2026');
  });

  it('gives today in the device’s own time zone', () => {
    expect(todayISO(new Date(2030, 0, 5, 23, 59))).toBe('2030-01-05');
    expect(todayISO(new Date(2030, 11, 31, 0, 1))).toBe('2030-12-31');
  });

  it('recognises real calendar dates only', () => {
    expect(isISODate('2028-02-29')).toBe(true);
    expect(isISODate('2030-02-29')).toBe(false);
    expect(isISODate('2030-13-01')).toBe(false);
    expect(isISODate('24/11/2026')).toBe(false);
    expect(isISODate('')).toBe(false);
  });

  it('pluralises the nouns the app uses', () => {
    expect(plural(1, 'pass')).toBe('1 pass');
    expect(plural(2, 'pass')).toBe('2 passes');
    expect(plural(1, 'day')).toBe('1 day');
    expect(plural(0, 'gym')).toBe('0 gyms');
  });
});

describe('buildSessionsCsv', () => {
  const today = '2030-03-10';
  const base = { group_id: 'g', outlet_id: null, place_name: null, time_zone: null, end_time: null, note: null, created_by: null };
  const data: GroupData = {
    group: { id: 'g', name: 'Test', share_token: 't', currency: 'SGD', time_zone: 'Asia/Singapore' },
    members: [
      { id: 'a', group_id: 'g', name: 'Ana', active: true, user_id: null },
      { id: 'b', group_id: 'g', name: '=Ben, "the" climber', active: true, user_id: null },
      { id: 'c', group_id: 'g', name: 'Cho', active: false, user_id: null },
    ],
    gyms: [
      { id: 'y', group_id: 'g', name: 'Boulder Hall', default_validity_days: null },
      { id: 'z', group_id: 'g', name: 'Tokyo Wall', default_validity_days: null, time_zone: 'Asia/Tokyo' },
    ],
    outlets: [{ id: 'o', gym_id: 'y', name: 'East' }],
    purchases: [],
    uses: [
      // Logged from the first session, by Ben on Ana's pass and by someone outside the group.
      { id: 'u1', group_id: 'g', gym_id: 'y', outlet_id: 'o', owner_id: 'a', used_by_id: 'b', used_on: '2030-03-01', pass_count: 2, session_id: 's1', created_at: '1' },
      { id: 'u2', group_id: 'g', gym_id: 'y', outlet_id: 'o', owner_id: 'a', used_by_id: null, used_on: '2030-03-01', pass_count: 1, session_id: 's1', created_at: '2' },
    ],
    repayments: [],
    sessions: [
      { ...base, id: 's4', gym_id: 'z', session_date: '2030-03-20', start_time: '19:00', end_time: '21:30', created_at: '4' },
      { ...base, id: 's1', gym_id: 'y', outlet_id: 'o', session_date: '2030-03-01', start_time: '14:00', end_time: '16:30', note: 'Top rope, then dinner', created_by: 'a', created_at: '1' },
      { ...base, id: 's2', gym_id: 'y', session_date: '2030-03-05', start_time: null, created_at: '2' },
      { ...base, id: 's3', gym_id: null, place_name: 'Brooklyn Bloc', time_zone: 'America/New_York', session_date: '2030-03-05', start_time: '09:00', created_by: 'b', created_at: '3' },
    ],
    session_attendees: [
      { session_id: 's1', member_id: 'a', status: 'going' },
      { session_id: 's1', member_id: 'b', status: 'going' },
      { session_id: 's1', member_id: 'c', status: 'declined' },
      { session_id: 's3', member_id: 'b', status: 'going' },
      { session_id: 's4', member_id: 'a', status: 'interested' },
    ],
  };
  const lines = () => buildSessionsCsv(data, today).split('\r\n');

  it('writes one row per session, oldest first, timed before "to be decided" on the same day', () => {
    const rows = lines();
    expect(rows[0]).toBe('date,start_time,end_time,time_zone,gym,outlet,place,status,going,interested,cant_go,climbed,passes_logged,note,planned_by');
    expect(rows).toHaveLength(6); // header, four sessions, and the empty string after the final line break
    expect(rows.slice(1, 5).map((r) => r.split(',').slice(0, 2).join(' '))).toEqual(['2030-03-01 14:00', '2030-03-05 09:00', '2030-03-05 ', '2030-03-20 19:00']);
  });

  it('gives a climbed gym session its answers, who logged a use, and the pass total', () => {
    expect(lines()[1]).toBe(
      '2030-03-01,14:00,16:30,Asia/Singapore,Boulder Hall,East,,climbed,"Ana; =Ben, ""the"" climber",,Cho,"\'=Ben, ""the"" climber (2); (outside the group) (1)",3,"Top rope, then dinner",Ana',
    );
  });

  it('gives a one-time place its name and own zone, counts it as climbed once past, and leaves the pass columns blank', () => {
    expect(lines()[2]).toBe('2030-03-05,09:00,,America/New_York,,,Brooklyn Bloc,climbed,"\'=Ben, ""the"" climber",,,,,,"\'=Ben, ""the"" climber"');
  });

  it('marks a past gym session with no uses as not logged, with a blank time when it was to be decided', () => {
    expect(lines()[3]).toBe('2030-03-05,,,Asia/Singapore,Boulder Hall,,,not logged,,,,,,,');
  });

  it('uses the gym’s own zone and keeps a future session as planned', () => {
    expect(lines()[4]).toBe('2030-03-20,19:00,21:30,Asia/Tokyo,Tokyo Wall,,,planned,,Ana,,,,,');
  });

  it('writes just the header for a group with no sessions', () => {
    expect(buildSessionsCsv({ ...data, sessions: [], session_attendees: [] }, today).trim().split('\r\n')).toHaveLength(1);
  });

  it('does not let a note or a place name start a formula', () => {
    const risky = {
      ...data,
      sessions: [{ ...base, id: 's9', gym_id: null, place_name: '=HYPERLINK("x")', session_date: '2030-04-01', start_time: null, note: '+1 bring shoes', created_at: '9' }],
      session_attendees: [],
    };
    const row = buildSessionsCsv(risky, today).split('\r\n')[1];
    expect(row).toContain('"\'=HYPERLINK(""x"")"');
    expect(row).toContain("'+1 bring shoes");
  });
});

describe('buildCsv', () => {
  const data: GroupData = {
    group: { id: 'g', name: 'Test', share_token: 't', currency: 'SGD' },
    members: [
      { id: 'a', group_id: 'g', name: 'Ana', active: true, user_id: null },
      { id: 'b', group_id: 'g', name: '=Ben, "the" climber', active: true, user_id: null },
    ],
    gyms: [{ id: 'y', group_id: 'g', name: 'Boulder Hall', default_validity_days: null }],
    outlets: [{ id: 'o', gym_id: 'y', name: 'East' }],
    purchases: [
      { id: 'p1', group_id: 'g', gym_id: 'y', outlet_id: 'o', owner_id: 'a', purchased_on: '2030-01-02', pass_count: 10, total_price_cents: 17450, expires_on: '2030-12-31', created_at: '1' },
      { id: 'p2', group_id: 'g', gym_id: 'y', outlet_id: null, owner_id: 'a', purchased_on: '2030-01-01', pass_count: 5, total_price_cents: null, expires_on: null, created_at: '2' },
    ],
    uses: [
      { id: 'u1', group_id: 'g', gym_id: 'y', outlet_id: 'o', owner_id: 'a', used_by_id: 'b', used_on: '2030-01-02', pass_count: 2, created_at: '3' },
      { id: 'u2', group_id: 'g', gym_id: 'y', outlet_id: null, owner_id: 'a', used_by_id: null, used_on: '2030-01-04', pass_count: 1, note: 'Sold to Jo, "cash"', created_at: '5' },
    ],
    repayments: [
      { id: 'r1', group_id: 'g', from_member_id: 'b', to_member_id: 'a', amount_cents: 3490, paid_on: '2030-01-03', created_at: '4' },
    ],
    sessions: [],
    session_attendees: [],
  };

  it('writes one row per purchase, use and repayment, oldest first', () => {
    expect(buildCsv(data).split('\r\n')).toEqual([
      'type,date,gym,outlet,pass_owner,used_by,passes,total_price,expires_on,paid_from,paid_to,amount,currency,comment',
      'purchase,2030-01-01,Boulder Hall,,Ana,,5,,,,,,SGD,',
      'purchase,2030-01-02,Boulder Hall,East,Ana,,10,174.50,2030-12-31,,,,SGD,',
      'use,2030-01-02,Boulder Hall,East,Ana,"\'=Ben, ""the"" climber",2,,,,,,SGD,',
      'repayment,2030-01-03,,,,,,,,"\'=Ben, ""the"" climber",Ana,34.90,SGD,',
      'use,2030-01-04,Boulder Hall,,Ana,(outside the group),1,,,,,,SGD,"Sold to Jo, ""cash"""',
      '',
    ]);
  });

  it('writes a visit on a pass from outside the group with that as the owner and no pass count', () => {
    const visit = { id: 'u3', group_id: 'g', gym_id: 'y', outlet_id: 'o', owner_id: null, used_by_id: 'a', used_on: '2030-01-05', pass_count: 1, note: 'Day pass', created_at: '6' };
    const lines = buildCsv({ ...data, uses: [...data.uses, visit] }).split('\r\n');
    expect(lines.at(-2)).toBe('use,2030-01-05,Boulder Hall,East,(outside the group),Ana,,,,,,,SGD,Day pass');
  });

  it('writes just the header for an empty group', () => {
    const empty = { ...data, purchases: [], uses: [], repayments: [] };
    expect(buildCsv(empty).trim().split('\r\n')).toHaveLength(1);
  });
});
