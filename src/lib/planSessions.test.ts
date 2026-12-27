import { describe, expect, it } from 'vitest';
import type { AttendanceStatus, Session, SessionAttendee } from '../core/ledger';
import {
  OUTSIDE,
  attendanceCount,
  attendanceSummary,
  buildPlan,
  dayLabel,
  dayMarks,
  defaultSelectedDay,
  dotsFor,
  markNames,
  sessionOfUses,
  upcomingSessions,
  type CalendarUse,
} from './calendar';

/** Seen on Thursday 3 December 2026. Made-up members, gyms and sessions. */
const TODAY = '2026-12-03';
const [ANA, BEN, CHO] = ['ana', 'ben', 'cho'];
const [HALL, LAB] = ['hall', 'lab'];

let stamp = 0;
function session(id: string, date: string, over: Partial<Session> = {}): Session {
  return {
    id,
    group_id: 'g',
    gym_id: HALL,
    outlet_id: null,
    place_name: null,
    time_zone: null,
    session_date: date,
    start_time: '19:00',
    end_time: null,
    note: null,
    created_by: ANA,
    created_at: String(++stamp).padStart(4, '0'),
    ...over,
  };
}
const place = (id: string, date: string, over: Partial<Session> = {}) =>
  session(id, date, { gym_id: null, place_name: 'Tokyo Wall', time_zone: 'Asia/Tokyo', ...over });
function use(id: string, date: string, gym: string, climber: string | null, over: Partial<CalendarUse> = {}): CalendarUse {
  return { id, gym_id: gym, outlet_id: null, used_by_id: climber, used_on: date, pass_count: 1, created_at: String(++stamp).padStart(4, '0'), ...over };
}
const answer = (sessionId: string, memberId: string, status: AttendanceStatus = 'going'): SessionAttendee => ({
  session_id: sessionId,
  member_id: memberId,
  status,
});
/** `who` is the people filter: one climber, several, or left out for everyone. */
const plan = (sessions: Session[], uses: CalendarUse[] = [], attendees: SessionAttendee[] = [], who?: string | string[], today = TODAY) =>
  buildPlan({ sessions, uses, attendees, today, selected: who === undefined ? undefined : new Set([who].flat()) });
const names = (id: string) => ({ [ANA]: 'Ana', [BEN]: 'Ben', [CHO]: 'Cho' })[id] ?? id;
const gymNames = (id: string) => ({ [HALL]: 'Boulder Hall', [LAB]: 'Cliff Lab' })[id] ?? id;

describe('sessionOfUses: which session a use is shown under', () => {
  it('a use logged from a session belongs to it', () => {
    const sessions = [session('s1', '2026-12-05')];
    expect(sessionOfUses([use('u1', '2026-12-05', HALL, ANA, { session_id: 's1' })], sessions)).toEqual(new Map([['u1', 's1']]));
  });

  it('keeps a morning and an evening visit to the same gym apart by their links', () => {
    const sessions = [session('am', '2026-12-05', { start_time: '09:00' }), session('pm', '2026-12-05', { start_time: '19:00' })];
    const uses = [
      use('u1', '2026-12-05', HALL, ANA, { session_id: 'am' }),
      use('u2', '2026-12-05', HALL, ANA, { session_id: 'pm' }),
      use('u3', '2026-12-05', HALL, BEN, { session_id: 'pm' }),
    ];
    expect(sessionOfUses(uses, sessions)).toEqual(
      new Map([
        ['u1', 'am'],
        ['u2', 'pm'],
        ['u3', 'pm'],
      ]),
    );
  });

  it('an unlinked use joins the only session that day at its gym', () => {
    const sessions = [session('s1', '2026-12-05'), session('s2', '2026-12-05', { gym_id: LAB })];
    expect(sessionOfUses([use('u1', '2026-12-05', HALL, ANA), use('u2', '2026-12-05', LAB, BEN, { session_id: null })], sessions)).toEqual(
      new Map([
        ['u1', 's1'],
        ['u2', 's2'],
      ]),
    );
  });

  it('an unlinked use stays on its own when two sessions that day are at its gym', () => {
    const sessions = [session('am', '2026-12-05', { start_time: '09:00' }), session('pm', '2026-12-05')];
    expect(sessionOfUses([use('u1', '2026-12-05', HALL, ANA)], sessions).size).toBe(0);
  });

  it('an unlinked use stays on its own on another day, at another gym, or beside a one-time place', () => {
    const sessions = [session('s1', '2026-12-05'), place('p1', '2026-12-06')];
    const uses = [use('u1', '2026-12-04', HALL, ANA), use('u2', '2026-12-05', LAB, ANA), use('u3', '2026-12-06', HALL, ANA)];
    expect(sessionOfUses(uses, sessions).size).toBe(0);
  });

  it('ignores the outlet: the gym decides', () => {
    const sessions = [session('s1', '2026-12-05', { outlet_id: 'east' })];
    expect(sessionOfUses([use('u1', '2026-12-05', HALL, ANA, { outlet_id: 'west' })], sessions).get('u1')).toBe('s1');
  });

  it('a link to a session that was cancelled, or on another day, falls back to the day’s only session or none', () => {
    const sessions = [session('s1', '2026-12-05'), session('s2', '2026-12-08')];
    const uses = [
      use('gone', '2026-12-05', HALL, ANA, { session_id: 'cancelled' }),
      use('moved', '2026-12-06', HALL, ANA, { session_id: 's1' }),
      use('late', '2026-12-08', HALL, ANA, { session_id: 's1' }),
    ];
    expect(sessionOfUses(uses, sessions)).toEqual(
      new Map([
        ['gone', 's1'],
        ['late', 's2'],
      ]),
    );
  });
});

describe('buildPlan: status', () => {
  it('a session today or later with nothing logged is planned', () => {
    const days = plan([session('today', TODAY), session('later', '2026-12-05')]);
    expect(days.get(TODAY)!.sessions[0].status).toBe('planned');
    expect(days.get('2026-12-05')!.sessions[0].status).toBe('planned');
  });

  it('a gym session with a use under it is climbed, whenever it is', () => {
    const days = plan([session('s1', TODAY), session('s2', '2026-11-20')], [use('u1', TODAY, HALL, ANA, { session_id: 's1' }), use('u2', '2026-11-20', HALL, BEN)]);
    expect(days.get(TODAY)!.sessions[0]).toMatchObject({ status: 'climbed', useIds: ['u1'], climbers: [{ memberId: ANA, passes: 1 }] });
    expect(days.get('2026-11-20')!.sessions[0]).toMatchObject({ status: 'climbed', useIds: ['u2'] });
    // Folded into the session, so not also a climb of its own.
    expect(days.get(TODAY)!.climbs).toEqual([]);
    expect(days.get('2026-11-20')!.climbs).toEqual([]);
  });

  it('a past gym session with nothing logged stays, as not logged', () => {
    const days = plan([session('s1', '2026-12-02')], [], [answer('s1', ANA)]);
    expect(days.get('2026-12-02')!.sessions[0]).toMatchObject({ status: 'not-logged', going: [ANA], climbers: [], useIds: [] });
  });

  it('a past one-time place counts as climbed for everyone marked going', () => {
    const days = plan([place('p1', '2026-12-01')], [], [answer('p1', ANA), answer('p1', BEN), answer('p1', CHO, 'interested')]);
    expect(days.get('2026-12-01')!.sessions[0]).toMatchObject({ status: 'climbed', going: [ANA, BEN], interested: [CHO], climbers: [] });
  });

  it('a one-time place today or later, or one nobody was going to, is only planned', () => {
    const days = plan([place('today', TODAY), place('nobody', '2026-12-01', { place_name: 'Empty Wall' })], [], [answer('today', ANA), answer('nobody', ANA, 'declined')]);
    expect(days.get(TODAY)!.sessions[0].status).toBe('planned');
    expect(days.get('2026-12-01')!.sessions[0]).toMatchObject({ status: 'planned', going: [], declined: [ANA] });
  });

  it('adds up passes per climber in the order first logged, including someone outside the group', () => {
    const uses = [
      use('u1', '2026-12-01', HALL, BEN, { session_id: 's1', pass_count: 2 }),
      use('u2', '2026-12-01', HALL, null, { session_id: 's1' }),
      use('u3', '2026-12-01', HALL, BEN, { session_id: 's1' }),
    ];
    expect(plan([session('s1', '2026-12-01')], uses).get('2026-12-01')!.sessions[0].climbers).toEqual([
      { memberId: BEN, passes: 3 },
      { memberId: null, passes: 1 },
    ]);
  });
});

describe('buildPlan: several sessions on one day', () => {
  it('orders a day by start time, with "time to be decided" last, then in the order planned', () => {
    const days = plan([
      session('tbd', '2026-12-05', { start_time: null }),
      session('evening', '2026-12-05', { start_time: '19:00' }),
      session('morning', '2026-12-05', { start_time: '09:30', gym_id: LAB }),
      session('evening2', '2026-12-05', { start_time: '19:00', gym_id: LAB }),
      session('tbd2', '2026-12-05', { start_time: null }),
    ]);
    expect(days.get('2026-12-05')!.sessions.map((s) => s.session.id)).toEqual(['morning', 'evening', 'evening2', 'tbd', 'tbd2']);
  });

  it('two sessions at one gym keep their own uses, and an unlinked use that day is a climb of its own', () => {
    const sessions = [session('am', '2026-12-01', { start_time: '09:00' }), session('pm', '2026-12-01', { start_time: '19:00' })];
    const uses = [
      use('u1', '2026-12-01', HALL, ANA, { session_id: 'am' }),
      use('u2', '2026-12-01', HALL, ANA, { session_id: 'pm' }),
      use('u3', '2026-12-01', HALL, CHO),
    ];
    const day = plan(sessions, uses).get('2026-12-01')!;
    expect(day.sessions.map((s) => [s.session.id, s.status, s.useIds])).toEqual([
      ['am', 'climbed', ['u1']],
      ['pm', 'climbed', ['u2']],
    ]);
    expect(day.climbs).toHaveLength(1);
    expect(day.climbs[0]).toMatchObject({ gymId: HALL, useIds: ['u3'], climbers: [{ memberId: CHO, passes: 1 }] });
  });

  it('a day can hold sessions and separate climbs at other gyms', () => {
    const day = plan([session('s1', '2026-12-01')], [use('u1', '2026-12-01', LAB, BEN)]).get('2026-12-01')!;
    expect(day.sessions[0].status).toBe('not-logged');
    expect(day.climbs.map((c) => c.gymId)).toEqual([LAB]);
  });

  it('with no sessions it is exactly the climbs by day', () => {
    const days = plan([], [use('u1', '2026-12-01', HALL, ANA), use('u2', '2026-12-01', LAB, BEN), use('u3', '2026-11-20', HALL, ANA)]);
    expect([...days.keys()].sort()).toEqual(['2026-11-20', '2026-12-01']);
    expect(days.get('2026-12-01')).toMatchObject({ sessions: [], climbs: [{ gymId: HALL }, { gymId: LAB }] });
  });

  it('a day with nothing on it is absent', () => {
    expect(plan([], []).size).toBe(0);
    expect(plan([session('s1', '2026-12-05')]).has('2026-12-04')).toBe(false);
  });
});

describe('buildPlan: the people filter', () => {
  const sessions = [session('s1', '2026-12-05'), session('s2', '2026-12-06', { gym_id: LAB }), session('s3', '2026-12-07')];
  const attendees = [answer('s1', ANA), answer('s1', BEN, 'interested'), answer('s2', BEN), answer('s2', ANA, 'declined'), answer('s3', CHO)];

  it('keeps the sessions the member is going to or interested in', () => {
    expect([...plan(sessions, [], attendees, ANA).keys()]).toEqual(['2026-12-05']);
    expect([...plan(sessions, [], attendees, BEN).keys()].sort()).toEqual(['2026-12-05', '2026-12-06']);
    expect([...plan(sessions, [], attendees, CHO).keys()]).toEqual(['2026-12-07']);
    expect(plan(sessions, [], attendees).size).toBe(3);
  });

  it('a member who said they can’t go, or has not answered, does not see the session', () => {
    expect(plan(sessions, [], attendees, ANA).has('2026-12-06')).toBe(false);
    expect(plan(sessions, [], attendees, ANA).has('2026-12-07')).toBe(false);
  });

  it('keeps a session the member climbed at even with no answer, and shows only their climbing', () => {
    const past = [session('s1', '2026-12-01')];
    const uses = [use('u1', '2026-12-01', HALL, ANA, { session_id: 's1' }), use('u2', '2026-12-01', HALL, CHO, { session_id: 's1' })];
    const forCho = plan(past, uses, [answer('s1', ANA)], CHO).get('2026-12-01')!.sessions[0];
    expect(forCho).toMatchObject({ status: 'climbed', useIds: ['u2'], climbers: [{ memberId: CHO, passes: 1 }] });
    expect(plan(past, uses, [answer('s1', ANA)], BEN).size).toBe(0);
  });

  it('never turns a climbed session into "not logged" for a member who was going but did not climb', () => {
    const past = [session('s1', '2026-12-01')];
    const uses = [use('u1', '2026-12-01', HALL, ANA, { session_id: 's1' })];
    const forBen = plan(past, uses, [answer('s1', ANA), answer('s1', BEN)], BEN).get('2026-12-01')!.sessions[0];
    expect(forBen).toMatchObject({ status: 'climbed', climbers: [], useIds: [] });
  });

  it('narrows separate climbs to the member, as before', () => {
    const days = plan([], [use('u1', '2026-12-01', HALL, ANA), use('u2', '2026-12-01', LAB, BEN)], [], BEN);
    expect(days.get('2026-12-01')!.climbs.map((c) => c.gymId)).toEqual([LAB]);
  });

  it('a past one-time place is the member’s day only if they were going or interested', () => {
    const sessionsPast = [place('p1', '2026-12-01')];
    const who = [answer('p1', ANA), answer('p1', BEN, 'declined')];
    expect(plan(sessionsPast, [], who, ANA).get('2026-12-01')!.sessions[0].status).toBe('climbed');
    expect(plan(sessionsPast, [], who, BEN).size).toBe(0);
  });

  it('with several people selected, keeps a session any of them is going to or interested in', () => {
    expect([...plan(sessions, [], attendees, [ANA, CHO]).keys()].sort()).toEqual(['2026-12-05', '2026-12-07']);
    expect([...plan(sessions, [], attendees, [BEN, CHO]).keys()].sort()).toEqual(['2026-12-05', '2026-12-06', '2026-12-07']);
    // Everyone's answers stay on the card whoever is selected.
    expect(plan(sessions, [], attendees, [ANA, CHO]).get('2026-12-05')!.sessions[0]).toMatchObject({ going: [ANA], interested: [BEN] });
  });

  it('with several people selected, lists only their climbing, on sessions and on separate climbs', () => {
    const past = [session('s1', '2026-12-01')];
    const uses = [
      use('u1', '2026-12-01', HALL, ANA, { session_id: 's1' }),
      use('u2', '2026-12-01', HALL, BEN, { session_id: 's1', pass_count: 2 }),
      use('u3', '2026-12-01', HALL, CHO, { session_id: 's1' }),
      use('u4', '2026-12-01', LAB, BEN),
      use('u5', '2026-12-01', LAB, CHO),
    ];
    const day = plan(past, uses, [], [ANA, BEN]).get('2026-12-01')!;
    expect(day.sessions[0]).toMatchObject({
      status: 'climbed',
      useIds: ['u1', 'u2'],
      climbers: [
        { memberId: ANA, passes: 1 },
        { memberId: BEN, passes: 2 },
      ],
    });
    expect(day.climbs).toMatchObject([{ gymId: LAB, useIds: ['u4'], climbers: [{ memberId: BEN, passes: 1 }] }]);
  });

  it('keeps a session someone outside the group climbed at only when they are selected', () => {
    const past = [session('s1', '2026-12-01')];
    const uses = [use('u1', '2026-12-01', HALL, null, { session_id: 's1' }), use('u2', '2026-12-02', LAB, null)];
    expect(plan(past, uses, [], [ANA, BEN]).size).toBe(0);
    const days = plan(past, uses, [], [ANA, OUTSIDE]);
    expect(days.get('2026-12-01')!.sessions[0]).toMatchObject({ status: 'climbed', climbers: [{ memberId: null, passes: 1 }] });
    expect(days.get('2026-12-02')!.climbs[0].climbers).toEqual([{ memberId: null, passes: 1 }]);
  });

  it('selecting nobody leaves nothing, and no selection at all leaves everything', () => {
    const uses = [use('u1', '2026-12-01', HALL, ANA), use('u2', '2026-12-02', LAB, null)];
    expect(plan(sessions, uses, attendees, []).size).toBe(0);
    expect(plan(sessions, uses, attendees).size).toBe(5);
    // A session nobody has answered shows for everyone, but for no selection of people.
    const unanswered = [session('quiet', '2026-12-09')];
    expect(plan(unanswered).size).toBe(1);
    expect(plan(unanswered, [], [], [ANA, BEN, CHO, OUTSIDE]).size).toBe(0);
  });
});

describe('buildPlan: a visit on a pass from outside the group', () => {
  it('makes a gym session climbed, with the climber listed and no passes', () => {
    const sessions = [session('s1', '2026-12-01')];
    const uses = [use('u1', '2026-12-01', HALL, BEN, { session_id: 's1', owner_id: null }), use('u2', '2026-12-01', HALL, ANA, { session_id: 's1', owner_id: ANA, pass_count: 2 })];
    const [entry] = plan(sessions, uses).get('2026-12-01')!.sessions;
    expect(entry.status).toBe('climbed');
    expect(entry.climbers).toEqual([
      { memberId: BEN, passes: 0 },
      { memberId: ANA, passes: 2 },
    ]);
    expect(entry.useIds).toEqual(['u1', 'u2']);
  });

  it('is a separate climb when it belongs to no session, and shows under the members-only Plan', () => {
    const days = buildPlan({ sessions: [], uses: [use('u1', '2026-12-01', LAB, CHO, { owner_id: null })], attendees: [], today: TODAY, membersOnly: true });
    expect(days.get('2026-12-01')!.climbs.map((c) => [c.gymId, c.climbers])).toEqual([[LAB, [{ memberId: CHO, passes: 0 }]]]);
  });
});

describe('buildPlan: members only', () => {
  const membersOnly = (sessions: Session[], uses: CalendarUse[], attendees: SessionAttendee[] = [], who?: string[]) =>
    buildPlan({ sessions, uses, attendees, today: TODAY, membersOnly: true, selected: who && new Set(who) });

  it('leaves out a climb by someone outside the group, and the day if that was all', () => {
    const uses = [use('u1', '2026-12-01', HALL, null), use('u2', '2026-12-01', HALL, ANA), use('u3', '2026-12-02', LAB, null, { pass_count: 2 })];
    const days = membersOnly([], uses);
    expect([...days.keys()]).toEqual(['2026-12-01']);
    expect(days.get('2026-12-01')!.climbs.map((c) => [c.gymId, c.climbers.map((p) => p.memberId)])).toEqual([[HALL, [ANA]]]);
    // Without the option they are all there, as on the session screen.
    expect([...plan([], uses).keys()].sort()).toEqual(['2026-12-01', '2026-12-02']);
  });

  it('keeps a session only they climbed at as climbed, with nobody listed', () => {
    const sessions = [session('s1', '2026-12-01')];
    const uses = [use('u1', '2026-12-01', HALL, null, { session_id: 's1' })];
    const [entry] = membersOnly(sessions, uses, [answer('s1', ANA)]).get('2026-12-01')!.sessions;
    expect(entry.status).toBe('climbed');
    expect(entry.climbers).toEqual([]);
    expect(entry.useIds).toEqual([]);
  });

  it('lists only the members on a session they shared', () => {
    const sessions = [session('s1', '2026-12-01')];
    const uses = [use('u1', '2026-12-01', HALL, null, { session_id: 's1', pass_count: 2 }), use('u2', '2026-12-01', HALL, BEN, { session_id: 's1' })];
    const [entry] = membersOnly(sessions, uses).get('2026-12-01')!.sessions;
    expect(entry.climbers).toEqual([{ memberId: BEN, passes: 1 }]);
    expect(entry.useIds).toEqual(['u2']);
  });

  it('works with the people filter, and ignores OUTSIDE in a selection', () => {
    const uses = [use('u1', '2026-12-01', HALL, null), use('u2', '2026-12-01', LAB, ANA), use('u3', '2026-12-02', LAB, BEN)];
    expect([...membersOnly([], uses, [], [ANA]).keys()]).toEqual(['2026-12-01']);
    expect(membersOnly([], uses, [], [ANA]).get('2026-12-01')!.climbs.map((c) => c.gymId)).toEqual([LAB]);
    expect(membersOnly([], uses, [], [OUTSIDE]).size).toBe(0);
  });
});

describe('dayMarks: dots and rings under a day', () => {
  const marksOf = (sessions: Session[], uses: CalendarUse[] = [], attendees: SessionAttendee[] = [], date = '2026-12-05') =>
    dayMarks(plan(sessions, uses, attendees).get(date)).map((m) => [m.kind, m.gymId]);

  it('nothing for a day with nothing on it', () => {
    expect(dayMarks(undefined)).toEqual([]);
  });

  it('a ring per planned session, in the gym’s colour, even two at the same gym', () => {
    expect(marksOf([session('am', '2026-12-05', { start_time: '09:00' }), session('pm', '2026-12-05'), session('lab', '2026-12-05', { gym_id: LAB, start_time: '20:00' })])).toEqual([
      ['planned', HALL],
      ['planned', HALL],
      ['planned', LAB],
    ]);
  });

  it('a one-time place has no gym: its ring is grey', () => {
    expect(marksOf([place('p1', '2026-12-05')])).toEqual([['planned', null]]);
  });

  it('a climbed session shows a dot, once per gym, before any rings', () => {
    const sessions = [session('s1', '2026-12-01', { start_time: '09:00' }), session('s2', '2026-12-01', { gym_id: LAB })];
    const uses = [use('u1', '2026-12-01', HALL, ANA, { session_id: 's1' }), use('u2', '2026-12-01', HALL, BEN, { session_id: 's1' })];
    expect(marksOf(sessions, uses, [], '2026-12-01')).toEqual([
      ['climbed', HALL],
      ['planned', LAB],
    ]);
  });

  it('a gym climbed in a session and again outside one still has one dot', () => {
    const sessions = [session('am', '2026-12-01', { start_time: '09:00' }), session('pm', '2026-12-01')];
    const uses = [use('u1', '2026-12-01', HALL, ANA, { session_id: 'am' }), use('u2', '2026-12-01', HALL, CHO), use('u3', '2026-12-01', LAB, CHO)];
    expect(marksOf(sessions, uses, [], '2026-12-01')).toEqual([
      ['climbed', HALL],
      ['climbed', LAB],
      ['planned', HALL],
    ]);
  });

  it('a past one-time place people went to is a grey dot; a past gym session with nothing logged keeps its ring', () => {
    expect(marksOf([place('p1', '2026-12-01')], [], [answer('p1', ANA)], '2026-12-01')).toEqual([['climbed', null]]);
    expect(marksOf([session('s1', '2026-12-01')], [], [answer('s1', ANA)], '2026-12-01')).toEqual([['planned', HALL]]);
  });

  it('gives every mark a key of its own', () => {
    const marks = dayMarks(plan([session('am', '2026-12-05', { start_time: '09:00' }), session('pm', '2026-12-05'), place('p1', '2026-12-05'), place('p2', '2026-12-05')]).get('2026-12-05'));
    expect(new Set(marks.map((m) => m.key)).size).toBe(4);
  });

  it('more marks than fit become "+N", like gyms climbed', () => {
    const marks = dayMarks(plan([session('a', '2026-12-05'), session('b', '2026-12-05'), session('c', '2026-12-05'), session('d', '2026-12-05')]).get('2026-12-05'));
    expect(dotsFor(marks).shown).toHaveLength(2);
    expect(dotsFor(marks).more).toBe(2);
    expect(dotsFor(marks.slice(0, 3))).toMatchObject({ more: 0 });
  });
});

describe('the name of a day with sessions', () => {
  const marksFor = (sessions: Session[], uses: CalendarUse[], attendees: SessionAttendee[], date: string) => dayMarks(plan(sessions, uses, attendees).get(date));

  it('names planned sessions', () => {
    expect(dayLabel('2026-12-05', [], TODAY, ['Boulder Hall'])).toBe('Saturday 5 December, planned at Boulder Hall');
    expect(dayLabel('2026-12-05', [], TODAY, ['Boulder Hall', 'Tokyo Wall'])).toBe('Saturday 5 December, planned at Boulder Hall and Tokyo Wall');
    expect(dayLabel(TODAY, [], TODAY, ['Cliff Lab'])).toBe('Thursday 3 December, today, planned at Cliff Lab');
  });

  it('names climbing first, then what is planned', () => {
    expect(dayLabel(TODAY, ['Boulder Hall'], TODAY, ['Cliff Lab', 'Tokyo Wall'])).toBe(
      'Thursday 3 December, today, climbed at Boulder Hall, planned at Cliff Lab and Tokyo Wall',
    );
  });

  it('is unchanged for a day with no sessions', () => {
    expect(dayLabel('2026-12-01', ['Boulder Hall', 'Cliff Lab'], TODAY)).toBe('Tuesday 1 December, climbed at Boulder Hall and Cliff Lab');
    expect(dayLabel('2026-12-01', [], TODAY)).toBe('Tuesday 1 December, no climbing logged');
    expect(dayLabel('2026-12-01', [], TODAY, [])).toBe('Tuesday 1 December, no climbing logged');
  });

  it('markNames names gyms and one-time places, each once', () => {
    const sessions = [
      session('am', '2026-12-05', { start_time: '09:00' }),
      session('pm', '2026-12-05'),
      place('p1', '2026-12-05'),
      session('done', '2026-12-05', { gym_id: LAB }),
    ];
    const marks = marksFor(sessions, [use('u1', '2026-12-05', LAB, ANA)], [], '2026-12-05');
    expect(markNames(marks, 'planned', gymNames)).toEqual(['Boulder Hall', 'Tokyo Wall']);
    expect(markNames(marks, 'climbed', gymNames)).toEqual(['Cliff Lab']);
    const past = marksFor([place('p1', '2026-12-01')], [], [answer('p1', ANA)], '2026-12-01');
    expect(markNames(past, 'climbed', gymNames)).toEqual(['Tokyo Wall']);
  });
});

describe('upcomingSessions: "Next up"', () => {
  it('lists sessions from today onward, soonest first, by time within a day', () => {
    const days = plan([
      session('later', '2026-12-19', { gym_id: LAB }),
      session('past', '2026-12-01'),
      session('today-pm', TODAY, { start_time: '20:00' }),
      session('today-am', TODAY, { start_time: '08:00' }),
      place('trip', '2026-12-08'),
      session('january', '2027-01-04', { start_time: null }),
    ]);
    expect(upcomingSessions(days, TODAY).map((s) => s.session.id)).toEqual(['today-am', 'today-pm', 'trip', 'later', 'january']);
  });

  it('is a handful: five by default', () => {
    const many = Array.from({ length: 8 }, (_, i) => session(`s${i}`, `2026-12-${String(10 + i).padStart(2, '0')}`));
    expect(upcomingSessions(plan(many), TODAY).map((s) => s.session.id)).toEqual(['s0', 's1', 's2', 's3', 's4']);
    expect(upcomingSessions(plan(many), TODAY, 2)).toHaveLength(2);
  });

  it('leaves out a session already climbed today, and follows the member filter', () => {
    const sessions = [session('done', TODAY), session('next', '2026-12-05', { gym_id: LAB })];
    const uses = [use('u1', TODAY, HALL, ANA, { session_id: 'done' })];
    const attendees = [answer('next', BEN)];
    expect(upcomingSessions(plan(sessions, uses, attendees), TODAY).map((s) => s.session.id)).toEqual(['next']);
    expect(upcomingSessions(plan(sessions, uses, attendees, ANA), TODAY)).toEqual([]);
    expect(upcomingSessions(plan(sessions, uses, attendees, BEN), TODAY).map((s) => s.session.id)).toEqual(['next']);
  });

  it('is empty when nothing is planned', () => {
    expect(upcomingSessions(plan([], [use('u1', TODAY, HALL, ANA)]), TODAY)).toEqual([]);
  });
});

describe('who is coming, in words', () => {
  it('lists who is going and who is interested', () => {
    expect(attendanceSummary({ going: [ANA, BEN], interested: [CHO] }, names)).toBe('Going: Ana, Ben · Interested: Cho');
    expect(attendanceSummary({ going: [ANA], interested: [] }, names)).toBe('Going: Ana');
    expect(attendanceSummary({ going: [], interested: [BEN, CHO] }, names)).toBe('Interested: Ben, Cho');
    expect(attendanceSummary({ going: [], interested: [] }, names)).toBe('Nobody has answered yet');
  });

  it('counts them for a short line', () => {
    expect(attendanceCount({ going: [ANA], interested: [] })).toBe('1 going');
    expect(attendanceCount({ going: [ANA, BEN], interested: [CHO] })).toBe('2 going · 1 interested');
    expect(attendanceCount({ going: [], interested: [CHO] })).toBe('1 interested');
    expect(attendanceCount({ going: [], interested: [] })).toBe('no answers yet');
  });

  it('keeps the order people answered in', () => {
    const day = plan([session('s1', '2026-12-05')], [], [answer('s1', CHO), answer('s1', ANA), answer('s1', BEN, 'interested')]).get('2026-12-05')!;
    expect(attendanceSummary(day.sessions[0], names)).toBe('Going: Cho, Ana · Interested: Ben');
  });
});

describe('the day a month opens on', () => {
  it('counts a day with only a planned session', () => {
    const days = plan([session('s1', '2027-01-09'), session('s2', '2027-01-16')]);
    expect(defaultSelectedDay('2027-01-01', TODAY, days.keys())).toBe('2027-01-16');
    expect(defaultSelectedDay('2026-12-01', TODAY, days.keys())).toBe(TODAY);
    expect(defaultSelectedDay('2027-02-01', TODAY, days.keys())).toBeNull();
  });
});

describe('sessionOfUses with one-time places alongside gym sessions', () => {
  it('ignores one-time place sessions (gym_id: null) and matches unique gym/date sessions', () => {
    const sessions = [
      place('trip', '2026-12-05'),
      session('hall-day', '2026-12-05', { gym_id: HALL }),
      session('lab-am', '2026-12-05', { gym_id: LAB, start_time: '09:00' }),
      session('lab-pm', '2026-12-05', { gym_id: LAB, start_time: '19:00' }),
    ];
    const uses = [
      use('u-hall', '2026-12-05', HALL, ANA),
      use('u-lab-loose', '2026-12-05', LAB, BEN),
      use('u-lab-linked', '2026-12-05', LAB, CHO, { session_id: 'lab-pm' }),
    ];
    const assigned = sessionOfUses(uses, sessions);
    expect(assigned.get('u-hall')).toBe('hall-day');
    expect(assigned.has('u-lab-loose')).toBe(false);
    expect(assigned.get('u-lab-linked')).toBe('lab-pm');
  });
});

