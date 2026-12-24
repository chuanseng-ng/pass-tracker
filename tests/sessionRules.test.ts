/**
 * The rules for planned sessions, checked through the DataApi with made-up
 * data: sessions, answers, time zones and uses linked to a session.
 *
 * It always runs against the in-memory adapter the app uses in development.
 * Set PASS_TRACKER_TEST_DATABASE_URL (a database with every migration
 * applied) to run the very same checks through the real Postgres functions,
 * which shows the two backends agree. That leaves a few test groups behind.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createPgRpc } from '../scripts/lib/pgRpc';
import type { DataApi, RpcCaller, SessionInput } from '../src/data/api';
import { createLocalAdapter } from '../src/data/localAdapter';
import { createRpcAdapter } from '../src/data/rpcAdapter';

const databaseUrl = process.env.PASS_TRACKER_TEST_DATABASE_URL;
const direct = databaseUrl ? createPgRpc(databaseUrl) : null;
afterAll(async () => {
  await direct?.end();
});

const backends: [string, () => DataApi][] = [
  ['in-memory adapter', () => createLocalAdapter()],
  ...(direct ? ([['Postgres functions', () => createRpcAdapter(direct.rpc)]] as [string, () => DataApi][]) : []),
];

describe.each(backends)('planned sessions (%s)', (_label, makeApi) => {
  let api: DataApi;
  let token: string;
  let other: string;
  const ids: Record<string, string> = {};
  const data = () => api.getGroupData(token);

  /** A session at Boulder Hall on 6 April 2030, 7 pm, unless told otherwise. */
  const sessionInput = (over: Partial<SessionInput> = {}): SessionInput => ({
    gym_id: ids.hall,
    outlet_id: null,
    place_name: null,
    time_zone: null,
    session_date: '2030-04-06',
    start_time: '19:00',
    end_time: null,
    note: null,
    ...over,
  });
  const use = (over: Record<string, unknown> = {}) =>
    api.saveUse(token, {
      gym_id: ids.hall,
      outlet_id: null,
      owner_id: ids.Ana,
      used_by_id: ids.Ana,
      used_on: '2030-04-06',
      pass_count: 1,
      ...over,
    });

  beforeEach(async () => {
    api = makeApi();
    token = (await api.createGroup('Session rules', ['Ana', 'Ben', 'Cho'])).share_token;
    other = (await api.createGroup('Other group', ['Dee'])).share_token;
    for (const m of (await data()).members) ids[m.name] = m.id;
    ids.Dee = (await api.getGroupData(other)).members[0].id;
    ids.hall = (await api.saveGym(token, { name: 'Boulder Hall', default_validity_days: null })).id;
    ids.lab = (await api.saveGym(token, { name: 'Cliff Lab', default_validity_days: null })).id;
    ids.east = (await api.saveOutlet(token, { gym_id: ids.hall, name: 'East' })).id;
    ids.quay = (await api.saveOutlet(token, { gym_id: ids.lab, name: 'Quay' })).id;
    ids.otherGym = (await api.saveGym(other, { name: 'Far Wall', default_validity_days: null })).id;
  });

  describe('a use on a pass from outside the group', () => {
    it('is stored with no pass owner, and can be changed to a group pass and back', async () => {
      const visit = await use({ owner_id: null, used_by_id: ids.Ben, note: 'Day pass' });
      expect(visit).toMatchObject({ owner_id: null, used_by_id: ids.Ben, pass_count: 1, note: 'Day pass' });
      expect((await data()).uses.find((u) => u.id === visit.id)).toMatchObject({ owner_id: null, used_by_id: ids.Ben });
      expect(await use({ id: visit.id, owner_id: ids.Ana, used_by_id: ids.Ben })).toMatchObject({ owner_id: ids.Ana });
      expect(await use({ id: visit.id, owner_id: null, used_by_id: ids.Ben })).toMatchObject({ owner_id: null });
      await api.deleteUse(token, visit.id);
      expect((await data()).uses).toEqual([]);
    });

    it('must still involve the group: no owner and no climber is refused, as is a climber from another group', async () => {
      await expect(use({ owner_id: null, used_by_id: null })).rejects.toThrow();
      await expect(use({ owner_id: null, used_by_id: ids.Dee })).rejects.toThrow();
      const visit = await use({ owner_id: null, used_by_id: ids.Ben });
      await expect(use({ id: visit.id, owner_id: null, used_by_id: null })).rejects.toThrow();
      expect((await data()).uses).toHaveLength(1);
    });

    it('can belong to a session at its gym', async () => {
      const session = await api.saveSession(token, { ...sessionInput(), created_by: ids.Ana, going: [ids.Ana] });
      expect(await use({ owner_id: null, used_by_id: ids.Ana, session_id: session.id })).toMatchObject({ owner_id: null, session_id: session.id });
    });
  });

  describe('time zones', () => {
    it('a group is on Asia/Singapore unless created with a zone, and returns it with its data', async () => {
      expect((await data()).group.time_zone).toBe('Asia/Singapore');
      const tokyo = await api.createGroup('Tokyo climbers', ['Emi'], 'JPY', 'Asia/Tokyo');
      expect(tokyo.time_zone).toBe('Asia/Tokyo');
      expect((await api.getGroupData(tokyo.share_token)).group.time_zone).toBe('Asia/Tokyo');
    });

    it('an unknown zone at creation falls back to Asia/Singapore instead of failing', async () => {
      expect((await api.createGroup('Odd device', ['Flo'], 'SGD', 'Mars/Olympus')).time_zone).toBe('Asia/Singapore');
      expect((await api.createGroup('No zone', ['Gus'], 'SGD')).time_zone).toBe('Asia/Singapore');
    });

    it('the group zone can always be changed, to a known zone only', async () => {
      expect((await api.setGroupTimeZone(token, 'Europe/London')).time_zone).toBe('Europe/London');
      expect((await api.setGroupTimeZone(token, 'Asia/Kolkata')).time_zone).toBe('Asia/Kolkata');
      await expect(api.setGroupTimeZone(token, 'Singapore time')).rejects.toThrow(/unknown time zone/i);
      await expect(api.setGroupTimeZone(token, '')).rejects.toThrow(/unknown time zone/i);
      await expect(api.setGroupTimeZone('not-a-real-token', 'Asia/Tokyo')).rejects.toThrow(/unknown group link/i);
      expect((await data()).group.time_zone).toBe('Asia/Kolkata');
      expect((await api.getGroupData(other)).group.time_zone).toBe('Asia/Singapore');
    });

    it('a gym uses the group zone until given its own; leaving it out keeps it, null puts it back', async () => {
      expect((await data()).gyms.map((g) => g.time_zone)).toEqual([null, null]);
      const gym = { id: ids.hall, name: 'Boulder Hall', default_validity_days: null };
      expect((await api.saveGym(token, { ...gym, time_zone: 'Asia/Tokyo' })).time_zone).toBe('Asia/Tokyo');
      // What a phone on the previous version of the app sends: no time zone at all.
      expect((await api.saveGym(token, { ...gym, name: 'Boulder Hall 2' })).time_zone).toBe('Asia/Tokyo');
      expect((await data()).gyms[0]).toMatchObject({ name: 'Boulder Hall 2', time_zone: 'Asia/Tokyo' });
      await expect(api.saveGym(token, { ...gym, time_zone: 'Tokyo' })).rejects.toThrow(/unknown time zone/i);
      expect((await api.saveGym(token, { ...gym, time_zone: null })).time_zone).toBeNull();
      const abroad = await api.saveGym(token, { name: 'London Wall', default_validity_days: null, time_zone: 'Europe/London' });
      expect(abroad.time_zone).toBe('Europe/London');
    });
  });

  describe('saving a session', () => {
    it('stores a timed session at a gym and outlet, with the creator going', async () => {
      const saved = await api.saveSession(
        token,
        sessionInput({ outlet_id: ids.east, end_time: '21:30', note: '  Dinner after  ', created_by: ids.Ana }),
      );
      expect(saved).toMatchObject({
        gym_id: ids.hall,
        outlet_id: ids.east,
        place_name: null,
        time_zone: null,
        session_date: '2030-04-06',
        start_time: '19:00',
        end_time: '21:30',
        note: 'Dinner after',
        created_by: ids.Ana,
      });
      const d = await data();
      expect(d.sessions).toEqual([saved]);
      expect(d.session_attendees).toEqual([{ session_id: saved.id, member_id: ids.Ana, status: 'going' }]);
      expect((await api.getGroupData(other)).sessions).toEqual([]);
    });

    it('stores a session with just the day', async () => {
      const saved = await api.saveSession(token, sessionInput({ start_time: null }));
      expect(saved).toMatchObject({ start_time: null, end_time: null, created_by: null });
      expect((await data()).session_attendees).toEqual([]);
    });

    it('allows several sessions on one day, including two at the same gym', async () => {
      await api.saveSession(token, sessionInput({ start_time: '09:00' }));
      await api.saveSession(token, sessionInput({ start_time: '19:00' }));
      await api.saveSession(token, sessionInput({ gym_id: ids.lab, start_time: null }));
      const sessions = (await data()).sessions;
      expect(sessions).toHaveLength(3);
      expect(new Set(sessions.map((s) => s.session_date))).toEqual(new Set(['2030-04-06']));
    });

    it('marks exactly the members named as going, each once', async () => {
      const saved = await api.saveSession(token, sessionInput({ created_by: ids.Ana, going: [ids.Ben, ids.Cho, ids.Ben] }));
      const going = (await data()).session_attendees.filter((a) => a.session_id === saved.id);
      expect(going.map((a) => [a.member_id, a.status])).toEqual([
        [ids.Ben, 'going'],
        [ids.Cho, 'going'],
      ]);
      const nobody = await api.saveSession(token, sessionInput({ created_by: ids.Ana, going: [] }));
      expect((await data()).session_attendees.filter((a) => a.session_id === nobody.id)).toEqual([]);
    });

    it('stores a one-time place with its own time zone, or the group’s', async () => {
      const trip = await api.saveSession(token, sessionInput({ gym_id: null, place_name: '  Tokyo Wall  ', time_zone: 'Asia/Tokyo' }));
      expect(trip).toMatchObject({ gym_id: null, outlet_id: null, place_name: 'Tokyo Wall', time_zone: 'Asia/Tokyo' });
      const local = await api.saveSession(token, sessionInput({ gym_id: null, place_name: 'A friend’s wall', time_zone: null }));
      expect(local.time_zone).toBeNull();
      // Nothing was added to the gyms.
      expect((await data()).gyms.map((g) => g.name)).toEqual(['Boulder Hall', 'Cliff Lab']);
    });

    it('does not keep a time zone for a session at a gym', async () => {
      expect((await api.saveSession(token, sessionInput({ time_zone: 'Asia/Tokyo' }))).time_zone).toBeNull();
    });

    it('refuses a session that breaks the rules', async () => {
      const bad: [string, Partial<SessionInput>, RegExp][] = [
        ['both a gym and a place', { place_name: 'Tokyo Wall' }, /gym or a place name/i],
        ['neither a gym nor a place', { gym_id: null }, /gym or a place name/i],
        ['a blank place name', { gym_id: null, place_name: '   ' }, /gym or a place name/i],
        ['a place name that is too long', { gym_id: null, place_name: 'x'.repeat(61) }, /longer than 60/i],
        ['an end with no start', { start_time: null, end_time: '21:00' }, /needs a start time/i],
        ['an end before the start', { end_time: '18:59' }, /after the start time/i],
        ['an end equal to the start', { end_time: '19:00' }, /after the start time/i],
        ['a note that is too long', { note: 'x'.repeat(201) }, /longer than 200/i],
        ['an unknown zone for a place', { gym_id: null, place_name: 'Tokyo Wall', time_zone: 'Japan' }, /unknown time zone/i],
        ['an outlet of another gym', { outlet_id: ids.quay }, /./],
        ['an outlet on a one-time place', { gym_id: null, place_name: 'Tokyo Wall', outlet_id: ids.east }, /./],
        ['another group’s gym', { gym_id: ids.otherGym }, /./],
        ['a creator from another group', { created_by: ids.Dee }, /./],
        ['someone from another group going', { created_by: ids.Ana, going: [ids.Dee] }, /./],
      ];
      for (const [what, over, message] of bad) {
        await expect(api.saveSession(token, sessionInput(over)), what).rejects.toThrow(message);
      }
      await expect(api.saveSession('not-a-real-token', sessionInput())).rejects.toThrow(/unknown group link/i);
      const d = await data();
      expect(d.sessions).toEqual([]);
      expect(d.session_attendees).toEqual([]);
    });

    it('accepts a note of exactly 200 characters and a place name of exactly 60', async () => {
      const saved = await api.saveSession(token, sessionInput({ gym_id: null, place_name: 'p'.repeat(60), note: 'n'.repeat(200) }));
      expect(saved.place_name).toHaveLength(60);
      expect(saved.note).toHaveLength(200);
    });
  });

  describe('editing and deleting a session', () => {
    it('changes the time, place and note, and keeps who planned it and who answered', async () => {
      const saved = await api.saveSession(token, sessionInput({ created_by: ids.Ana, going: [ids.Ana, ids.Ben] }));
      const edited = await api.saveSession(
        token,
        sessionInput({ id: saved.id, session_date: '2030-04-07', start_time: null, note: 'Moved', created_by: ids.Cho, going: [ids.Cho] }),
      );
      expect(edited).toMatchObject({ id: saved.id, session_date: '2030-04-07', start_time: null, note: 'Moved', created_by: ids.Ana });
      expect((await data()).session_attendees.map((a) => a.member_id)).toEqual([ids.Ana, ids.Ben]);
    });

    it('can move a session with nothing logged to a one-time place and back', async () => {
      const saved = await api.saveSession(token, sessionInput());
      const away = await api.saveSession(token, sessionInput({ id: saved.id, gym_id: null, place_name: 'Tokyo Wall', time_zone: 'Asia/Tokyo' }));
      expect(away).toMatchObject({ gym_id: null, place_name: 'Tokyo Wall', time_zone: 'Asia/Tokyo' });
      const back = await api.saveSession(token, sessionInput({ id: saved.id, gym_id: ids.lab }));
      expect(back).toMatchObject({ gym_id: ids.lab, place_name: null, time_zone: null });
    });

    it('another group’s link can neither edit nor delete it', async () => {
      const saved = await api.saveSession(token, sessionInput());
      await expect(api.saveSession(other, sessionInput({ id: saved.id, gym_id: ids.otherGym }))).rejects.toThrow(/session not found/i);
      await expect(api.deleteSession(other, saved.id)).rejects.toThrow(/session not found/i);
      expect((await data()).sessions).toEqual([saved]);
    });

    it('deleting it removes its answers, and deleting it twice reports it', async () => {
      const saved = await api.saveSession(token, sessionInput({ created_by: ids.Ana }));
      const kept = await api.saveSession(token, sessionInput({ gym_id: ids.lab, created_by: ids.Ben }));
      await api.deleteSession(token, saved.id);
      const d = await data();
      expect(d.sessions.map((s) => s.id)).toEqual([kept.id]);
      expect(d.session_attendees).toEqual([{ session_id: kept.id, member_id: ids.Ben, status: 'going' }]);
      await expect(api.deleteSession(token, saved.id)).rejects.toThrow(/session not found/i);
    });

    it('a gym with a session cannot be deleted; removing an outlet just takes it off the session', async () => {
      const saved = await api.saveSession(token, sessionInput({ outlet_id: ids.east }));
      await expect(api.deleteGym(token, ids.hall)).rejects.toThrow();
      await api.deleteOutlet(token, ids.east);
      expect((await data()).sessions[0]).toMatchObject({ id: saved.id, gym_id: ids.hall, outlet_id: null });
      await api.deleteSession(token, saved.id);
      await api.deleteGym(token, ids.hall);
      expect((await data()).gyms.map((g) => g.name)).toEqual(['Cliff Lab']);
    });

    it('deleting a member removes their answers and keeps the session they planned', async () => {
      const eve = await api.saveMember(token, { name: 'Eve' });
      const saved = await api.saveSession(token, sessionInput({ created_by: eve.id, going: [eve.id, ids.Ana] }));
      await api.deleteMember(token, eve.id);
      const d = await data();
      expect(d.sessions[0]).toMatchObject({ id: saved.id, created_by: null });
      expect(d.session_attendees.map((a) => a.member_id)).toEqual([ids.Ana]);
    });
  });

  describe('answers', () => {
    it('a member can answer going, interested or declined, change it, and take it back', async () => {
      const saved = await api.saveSession(token, sessionInput({ created_by: ids.Ana }));
      const answers = async () => (await data()).session_attendees.map((a) => [a.member_id, a.status]);

      await api.setAttendance(token, saved.id, ids.Ben, 'interested');
      await api.setAttendance(token, saved.id, ids.Cho, 'declined');
      expect(await answers()).toEqual([
        [ids.Ana, 'going'],
        [ids.Ben, 'interested'],
        [ids.Cho, 'declined'],
      ]);
      // One answer per member per session: a new answer replaces the old one.
      await api.setAttendance(token, saved.id, ids.Ben, 'going');
      expect(await answers()).toEqual([
        [ids.Ana, 'going'],
        [ids.Ben, 'going'],
        [ids.Cho, 'declined'],
      ]);
      await api.setAttendance(token, saved.id, ids.Ana, null);
      await api.setAttendance(token, saved.id, ids.Ana, null);
      expect(await answers()).toEqual([
        [ids.Ben, 'going'],
        [ids.Cho, 'declined'],
      ]);
    });

    it('answers on two sessions are separate', async () => {
      const first = await api.saveSession(token, sessionInput());
      const second = await api.saveSession(token, sessionInput({ start_time: '09:00' }));
      await api.setAttendance(token, first.id, ids.Ben, 'going');
      await api.setAttendance(token, second.id, ids.Ben, 'declined');
      expect((await data()).session_attendees).toEqual([
        { session_id: first.id, member_id: ids.Ben, status: 'going' },
        { session_id: second.id, member_id: ids.Ben, status: 'declined' },
      ]);
    });

    it('refuses anything else, and anything across groups', async () => {
      const saved = await api.saveSession(token, sessionInput());
      const theirs = await api.saveSession(other, sessionInput({ gym_id: ids.otherGym }));
      await expect(api.setAttendance(token, saved.id, ids.Ben, 'maybe' as never)).rejects.toThrow(/going, interested or declined/i);
      await expect(api.setAttendance(token, saved.id, ids.Dee, 'going')).rejects.toThrow(/member not found/i);
      await expect(api.setAttendance(other, saved.id, ids.Dee, 'going')).rejects.toThrow(/session not found/i);
      await expect(api.setAttendance(token, theirs.id, ids.Ben, 'going')).rejects.toThrow(/session not found/i);
      await expect(api.setAttendance('not-a-real-token', saved.id, ids.Ben, 'going')).rejects.toThrow(/unknown group link/i);
      expect((await data()).session_attendees).toEqual([]);
      expect((await api.getGroupData(other)).session_attendees).toEqual([]);
    });
  });

  describe('uses linked to a session', () => {
    it('a use saved the old way has no session', async () => {
      const saved = await use();
      expect(saved.session_id ?? null).toBeNull();
      expect((await data()).uses[0].session_id ?? null).toBeNull();
    });

    it('a use logged from a session is linked to it, and two sessions at one gym keep their own', async () => {
      const morning = await api.saveSession(token, sessionInput({ start_time: '09:00' }));
      const evening = await api.saveSession(token, sessionInput({ start_time: '19:00' }));
      const first = await use({ session_id: morning.id });
      const second = await use({ session_id: evening.id, used_by_id: ids.Ben });
      expect(first.session_id).toBe(morning.id);
      expect(second.session_id).toBe(evening.id);
      expect((await data()).uses.map((u) => u.session_id)).toEqual([morning.id, evening.id]);
    });

    it('the link must be to a session of this group at the use’s own gym, never a one-time place', async () => {
      const atLab = await api.saveSession(token, sessionInput({ gym_id: ids.lab }));
      const trip = await api.saveSession(token, sessionInput({ gym_id: null, place_name: 'Tokyo Wall' }));
      const theirs = await api.saveSession(other, sessionInput({ gym_id: ids.otherGym }));
      for (const sessionId of [atLab.id, trip.id, theirs.id]) {
        await expect(use({ session_id: sessionId })).rejects.toThrow(/session not found at this gym/i);
      }
      expect((await data()).uses).toEqual([]);
    });

    it('editing without mentioning the session keeps the link; null removes it', async () => {
      const session = await api.saveSession(token, sessionInput());
      const saved = await use({ session_id: session.id });
      // What a phone on the previous version of the app sends: no session at all.
      const edited = await use({ id: saved.id, pass_count: 2 });
      expect(edited).toMatchObject({ pass_count: 2, session_id: session.id });
      expect((await use({ id: saved.id, pass_count: 2, session_id: null })).session_id).toBeNull();
      expect((await use({ id: saved.id, pass_count: 2, session_id: session.id })).session_id).toBe(session.id);
    });

    it('moving a linked use to another gym without mentioning the session takes it out of the session', async () => {
      const session = await api.saveSession(token, sessionInput());
      const saved = await use({ session_id: session.id });
      const moved = await use({ id: saved.id, gym_id: ids.lab });
      expect(moved).toMatchObject({ gym_id: ids.lab, session_id: null });
    });

    it('a session with uses logged keeps its gym, but can change time, outlet and note', async () => {
      const session = await api.saveSession(token, sessionInput());
      await use({ session_id: session.id });
      await expect(api.saveSession(token, sessionInput({ id: session.id, gym_id: ids.lab }))).rejects.toThrow(/session gym is locked/i);
      await expect(
        api.saveSession(token, sessionInput({ id: session.id, gym_id: null, place_name: 'Tokyo Wall' })),
      ).rejects.toThrow(/session gym is locked/i);
      const edited = await api.saveSession(token, sessionInput({ id: session.id, outlet_id: ids.east, start_time: '18:00', note: 'Earlier' }));
      expect(edited).toMatchObject({ gym_id: ids.hall, outlet_id: ids.east, start_time: '18:00', note: 'Earlier' });
    });

    it('cancelling a session keeps its uses, unlinked, and leaves other sessions’ uses alone', async () => {
      const morning = await api.saveSession(token, sessionInput({ start_time: '09:00' }));
      const evening = await api.saveSession(token, sessionInput({ start_time: '19:00' }));
      const first = await use({ session_id: morning.id });
      const second = await use({ session_id: evening.id });
      await api.deleteSession(token, morning.id);
      const uses = (await data()).uses;
      expect(uses.map((u) => [u.id, u.session_id ?? null])).toEqual([
        [first.id, null],
        [second.id, evening.id],
      ]);
      expect(uses[0]).toMatchObject({ gym_id: ids.hall, pass_count: 1, used_on: '2030-04-06' });
    });
  });
});

describe('the Postgres-function adapter: what it sends', () => {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const rpc: RpcCaller = async (fn, args) => {
    calls.push({ fn, args });
    return fn === 'get_group_data' ? { group: {}, members: [], gyms: [], outlets: [], purchases: [], uses: [], repayments: [] } : {};
  };
  const api = createRpcAdapter(rpc);
  const last = () => calls.at(-1)!;
  const useInput = { gym_id: 'g', outlet_id: null, owner_id: 'a', used_by_id: 'a', used_on: '2030-04-06', pass_count: 1 };
  const gymInput = { name: 'Hall', default_validity_days: null };

  it('sends a session whole, with no creator or going list unless given', async () => {
    await api.saveSession('tok', {
      gym_id: 'g',
      outlet_id: 'o',
      place_name: null,
      time_zone: null,
      session_date: '2030-04-06',
      start_time: '19:00',
      end_time: null,
      note: 'Hi',
    });
    expect(last()).toEqual({
      fn: 'save_session',
      args: {
        p_token: 'tok',
        p_id: null,
        p_gym_id: 'g',
        p_outlet_id: 'o',
        p_place_name: null,
        p_time_zone: null,
        p_session_date: '2030-04-06',
        p_start_time: '19:00',
        p_end_time: null,
        p_note: 'Hi',
        p_created_by: null,
        p_going: null,
      },
    });
    await api.saveSession('tok', {
      id: 's',
      gym_id: null,
      outlet_id: null,
      place_name: 'Tokyo Wall',
      time_zone: 'Asia/Tokyo',
      session_date: '2030-04-06',
      start_time: null,
      end_time: null,
      note: null,
      created_by: 'a',
      going: ['a', 'b'],
    });
    expect(last().args).toMatchObject({
      p_id: 's',
      p_gym_id: null,
      p_place_name: 'Tokyo Wall',
      p_time_zone: 'Asia/Tokyo',
      p_start_time: null,
      p_created_by: 'a',
      p_going: ['a', 'b'],
    });
  });

  it('sends answers, deletions and the group zone to their functions', async () => {
    await api.setAttendance('tok', 's', 'm', 'interested');
    expect(last()).toEqual({ fn: 'set_session_attendance', args: { p_token: 'tok', p_session_id: 's', p_member_id: 'm', p_status: 'interested' } });
    await api.setAttendance('tok', 's', 'm', null);
    expect(last().args.p_status).toBeNull();
    await api.deleteSession('tok', 's');
    expect(last()).toEqual({ fn: 'delete_session', args: { p_token: 'tok', p_id: 's' } });
    await api.setGroupTimeZone('tok', 'Asia/Tokyo');
    expect(last()).toEqual({ fn: 'set_group_time_zone', args: { p_token: 'tok', p_time_zone: 'Asia/Tokyo' } });
    await api.createGroup('G', ['A'], 'SGD', 'Asia/Tokyo');
    expect(last().args).toEqual({ p_name: 'G', p_member_names: ['A'], p_currency: 'SGD', p_time_zone: 'Asia/Tokyo' });
    await api.createGroup('G', ['A']);
    expect(last().args).toMatchObject({ p_currency: null, p_time_zone: null });
  });

  it('a use’s session: left out means keep (null), none is a blank, an id is itself', async () => {
    await api.saveUse('tok', useInput);
    expect(last().args.p_session_id).toBeNull();
    await api.saveUse('tok', { ...useInput, session_id: null });
    expect(last().args.p_session_id).toBe('');
    await api.saveUse('tok', { ...useInput, session_id: 's1' });
    expect(last().args.p_session_id).toBe('s1');
  });

  it('a gym’s time zone: left out means keep (null), the group’s is a blank, a zone is itself', async () => {
    await api.saveGym('tok', gymInput);
    expect(last().args.p_time_zone).toBeNull();
    await api.saveGym('tok', { ...gymInput, time_zone: null });
    expect(last().args.p_time_zone).toBe('');
    await api.saveGym('tok', { ...gymInput, time_zone: 'Asia/Tokyo' });
    expect(last().args.p_time_zone).toBe('Asia/Tokyo');
  });

  it('reads a group from a database that has no sessions yet as having none', async () => {
    const data = await api.getGroupData('tok');
    expect(data.sessions).toEqual([]);
    expect(data.session_attendees).toEqual([]);
  });
});
