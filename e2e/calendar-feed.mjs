/**
 * End-to-end check of the personal calendar feed, through the real database
 * functions and the real Worker, with made-up data. No browser.
 *
 *   SITE_URL=http://127.0.0.1:8787 RPC_URL=http://127.0.0.1:54321 npm run e2e:feed
 *
 * Needs the site served with its Worker (`npm run build`, then
 * `npx wrangler dev`) and the database API it was built for: `npm run dev:rpc`
 * in front of a local PostgreSQL with every migration applied (README, path
 * C), or a local Supabase. See "Trying the calendar feed" in the README.
 *
 * It creates a group, plans sessions (timed, day-only, in other time zones,
 * with no end time), answers them as one member (Going, Interested, Can't go,
 * no answer), then fetches that member's feed and checks it: status, headers,
 * exactly the Going and Interested sessions, the right moments in UTC, and
 * what an independent parser (ical.js) makes of the file. It then checks that
 * the feed follows a changed answer, that a reset link stops working, that
 * the feed key opens nothing else, and that group links are still served by
 * the app. It exits non-zero on the first thing that is not as expected.
 */
import ICAL from 'ical.js';

const SITE_URL = (process.env.SITE_URL ?? 'http://127.0.0.1:8787').replace(/\/+$/, '');
const RPC_URL = (process.env.RPC_URL ?? 'http://127.0.0.1:54321').replace(/\/+$/, '');
const ANON_KEY = process.env.ANON_KEY ?? 'local-dev';

let step = 0;
const done = (text) => console.log(`  ${String(++step).padStart(2)}. ${text}`);
const same = (actual, expected, what) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${what}: expected ${JSON.stringify(expected)} but found ${JSON.stringify(actual)}`);
  }
};

/** Calls a database function the way the app does. */
async function rpc(fn, args) {
  const response = await fetch(`${RPC_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.message ?? `${fn} failed with ${response.status}`);
  return body;
}
const rejects = async (promise, what) => {
  let failed = false;
  await promise.catch(() => (failed = true));
  if (!failed) throw new Error(`${what} was accepted`);
};

const feedUrl = (key) => `${SITE_URL}/feed/${key}.ics`;
/** Fetches a feed, never from a cache. */
const getFeed = (key) => fetch(feedUrl(key), { cache: 'no-store' });
/** The events of an iCalendar file, as ical.js reads them. */
function parse(text) {
  const calendar = new ICAL.Component(ICAL.parse(text));
  const events = calendar.getAllSubcomponents('vevent').map((v) => new ICAL.Event(v));
  return { calendar, events };
}
const brief = (event) => ({
  summary: event.summary,
  start: event.startDate.toString(),
  end: event.endDate.toString(),
  allDay: event.startDate.isDate,
  location: event.location,
  description: event.description,
});

try {
  // --- a group with gyms at home and abroad, and sessions of every kind ------
  const group = await rpc('create_group', {
    p_name: 'Feed Check Climbers',
    p_member_names: ['Ana', 'Ben', 'Cho'],
    p_currency: 'SGD',
    p_time_zone: 'Asia/Singapore',
  });
  const token = group.share_token;
  const members = Object.fromEntries((await rpc('get_group_data', { p_token: token })).members.map((m) => [m.name, m.id]));
  const gym = async (name, zone = null) =>
    (await rpc('save_gym', { p_token: token, p_id: null, p_name: name, p_default_validity_days: null, p_color: null, p_currency: null, p_time_zone: zone })).id;
  const hall = await gym('Boulder Hall');
  const east = (await rpc('save_outlet', { p_token: token, p_id: null, p_gym_id: hall, p_name: 'East' })).id;
  const tokyo = await gym('Tokyo Wall', 'Asia/Tokyo');
  const session = async (fields, by = 'Ana') =>
    (
      await rpc('save_session', {
        p_token: token,
        p_id: null,
        p_gym_id: null,
        p_outlet_id: null,
        p_place_name: null,
        p_time_zone: null,
        p_start_time: null,
        p_end_time: null,
        p_note: null,
        p_created_by: members[by],
        p_going: null,
        ...fields,
      })
    ).id;
  const answer = (sessionId, name, status) =>
    rpc('set_session_attendance', { p_token: token, p_session_id: sessionId, p_member_id: members[name], p_status: status });

  // Ana is Going to these three (she planned them).
  const timed = await session({
    p_gym_id: hall,
    p_outlet_id: east,
    p_session_date: '2027-01-16',
    p_start_time: '19:00',
    p_end_time: '21:30',
    p_note: 'Dinner after; bring chalk, tape',
  });
  const dayOnly = await session({ p_place_name: 'Dairy Farm crag', p_session_date: '2027-01-17' });
  // 07:30 in Tokyo is 22:30 the evening before in UTC; no end time, so two hours.
  const abroad = await session({ p_gym_id: tokyo, p_session_date: '2027-01-23', p_start_time: '07:30' });
  // New York in summer (UTC-4): 8:00 pm is midnight UTC, the next day.
  const summer = await session({
    p_place_name: 'Brooklyn Bloc',
    p_time_zone: 'America/New_York',
    p_session_date: '2027-07-10',
    p_start_time: '20:00',
    p_end_time: '22:00',
  });
  // Ben planned these; Ana is Interested in one, cannot go to another, and has not answered the third.
  const interested = await session({ p_gym_id: hall, p_session_date: '2027-01-30', p_start_time: '10:00', p_end_time: '12:00' }, 'Ben');
  await answer(interested, 'Ana', 'interested');
  const declined = await session({ p_gym_id: hall, p_session_date: '2027-02-06', p_start_time: '10:00' }, 'Ben');
  await answer(declined, 'Ana', 'declined');
  await session({ p_gym_id: hall, p_session_date: '2027-02-13', p_start_time: '10:00' }, 'Ben');
  await answer(timed, 'Ben', 'going');
  await answer(timed, 'Cho', 'interested');
  // A second group, whose sessions must never show up.
  const other = await rpc('create_group', { p_name: 'Other Climbers', p_member_names: ['Ana'] });
  const otherAna = (await rpc('get_group_data', { p_token: other.share_token })).members[0].id;
  await rpc('save_session', {
    p_token: other.share_token, p_id: null, p_gym_id: null, p_outlet_id: null, p_place_name: 'Other group wall', p_time_zone: null,
    p_session_date: '2027-01-16', p_start_time: '08:00', p_end_time: null, p_note: null, p_created_by: otherAna, p_going: null,
  });
  done('Created a group with seven sessions (timed, day-only, Tokyo, New York in summer, Interested, Can’t go, unanswered) and a second group');

  // --- the key, and the feed ---------------------------------------------------
  const key = (await rpc('get_calendar_feed_key', { p_token: token, p_member_id: members.Ana })).feed_key;
  if (!/^[0-9a-f]{64}$/.test(key)) throw new Error(`The feed key is "${key}"`);
  same((await rpc('get_calendar_feed_key', { p_token: token, p_member_id: members.Ana })).feed_key, key, 'The feed key, asked for again');
  if (key === token) throw new Error('The feed key is the group link');
  done('Ana’s feed key is 64 hex characters, the same when asked again, and not the group link');

  const response = await getFeed(key);
  same(response.status, 200, 'The feed’s status');
  same(response.headers.get('content-type'), 'text/calendar; charset=utf-8', 'The feed’s content type');
  same(response.headers.get('cache-control'), 'private, max-age=300', 'The feed’s cache lifetime');
  const text = await response.text();
  if (!text.startsWith('BEGIN:VCALENDAR\r\n') || !text.endsWith('END:VCALENDAR\r\n')) throw new Error('The feed is not one VCALENDAR');
  if (/[^\r]\n/.test(text)) throw new Error('The feed has a line ending that is not CRLF');
  const tooLong = text.split('\r\n').filter((line) => Buffer.byteLength(line, 'utf8') > 75);
  if (tooLong.length > 0) throw new Error(`The feed has lines longer than 75 octets: ${tooLong[0]}`);
  for (const secret of [token, key, ...Object.values(members), hall, east]) {
    if (text.includes(secret)) throw new Error('The feed contains a group link, a feed key or an internal id other than a session’s');
  }
  done('GET /feed/<key>.ics: 200, text/calendar; charset=utf-8, private max-age=300, CRLF lines of at most 75 octets, no group link inside');

  const { calendar, events } = parse(text);
  same(calendar.getFirstPropertyValue('x-wr-calname'), 'Pass tracker: Feed Check Climbers', 'The calendar’s name');
  same(calendar.getFirstPropertyValue('refresh-interval')?.toString(), 'PT1H', 'The suggested refresh interval');
  same(
    events.map(brief),
    [
      {
        summary: 'Boulder Hall · East',
        start: '2027-01-16T11:00:00Z',
        end: '2027-01-16T13:30:00Z',
        allDay: false,
        location: 'Boulder Hall, East',
        description: 'Dinner after; bring chalk, tape\nGoing: Ana, Ben\nInterested: Cho',
      },
      {
        summary: 'Dairy Farm crag',
        start: '2027-01-17',
        end: '2027-01-18',
        allDay: true,
        location: 'Dairy Farm crag',
        description: 'Time to be decided.\nGoing: Ana',
      },
      {
        summary: 'Tokyo Wall',
        start: '2027-01-22T22:30:00Z',
        end: '2027-01-23T00:30:00Z',
        allDay: false,
        location: 'Tokyo Wall',
        description: 'Going: Ana',
      },
      {
        summary: 'Boulder Hall (interested)',
        start: '2027-01-30T02:00:00Z',
        end: '2027-01-30T04:00:00Z',
        allDay: false,
        location: 'Boulder Hall',
        description: 'Going: Ben\nInterested: Ana',
      },
      {
        summary: 'Brooklyn Bloc',
        start: '2027-07-11T00:00:00Z',
        end: '2027-07-11T02:00:00Z',
        allDay: false,
        location: 'Brooklyn Bloc',
        description: 'Going: Ana',
      },
    ],
    'The events an independent parser reads from the feed',
  );
  same(
    events.map((e) => e.uid),
    [timed, dayOnly, abroad, interested, summer].map((id) => `session-${id}@pass-tracker`),
    'The events’ UIDs',
  );
  done('ical.js reads exactly the 5 Going and Interested sessions, with the right UTC moments, an all-day event, and "(interested)" in one title');
  console.log(`      parsed by ical.js: ${events.map((e) => `${e.summary} @ ${e.startDate.toString()}`).join(' | ')}`);

  // --- the feed follows the answers --------------------------------------------
  await answer(declined, 'Ana', 'going');
  await answer(interested, 'Ana', null);
  const after = parse(await (await getFeed(key)).text()).events.map((e) => e.summary);
  same(after, ['Boulder Hall · East', 'Dairy Farm crag', 'Tokyo Wall', 'Boulder Hall', 'Brooklyn Bloc'], 'The feed after two answers changed');
  const benKey = (await rpc('get_calendar_feed_key', { p_token: token, p_member_id: members.Ben })).feed_key;
  const ben = parse(await (await getFeed(benKey)).text()).events.map((e) => `${e.summary} ${e.startDate.toString()}`);
  same(
    ben,
    ['Boulder Hall · East 2027-01-16T11:00:00Z', 'Boulder Hall 2027-01-30T02:00:00Z', 'Boulder Hall 2027-02-06T02:00:00Z', 'Boulder Hall 2027-02-13T02:00:00Z'],
    'Ben’s own feed',
  );
  done('The feed follows changed answers, and Ben’s feed holds Ben’s sessions, not Ana’s');

  // --- what the key cannot do ----------------------------------------------------
  await rejects(rpc('get_group_data', { p_token: key }), 'The feed key as a group link');
  await rejects(rpc('save_member', { p_token: key, p_id: null, p_name: 'Intruder', p_active: true }), 'A write with the feed key');
  same(await rpc('get_calendar_feed', { p_feed_key: token }), null, 'The group link used as a feed key');
  same((await getFeed(token)).status, 404, 'The group link as a feed address');
  for (const path of [`/feed/${'0'.repeat(64)}.ics`, '/feed/nope.ics', `/feed/${key}`, `/feed/${key}.ics/more`, '/feed/']) {
    const miss = await fetch(`${SITE_URL}${path}`);
    same([miss.status, await miss.text()], [404, 'Not found\n'], `GET ${path}`);
  }
  same((await fetch(feedUrl(key), { method: 'POST' })).status, 405, 'POST to the feed');
  done('The feed key opens no group data and no writes; the group link opens no feed; unknown and malformed addresses are all the same 404');

  // --- resetting -----------------------------------------------------------------
  const fresh = (await rpc('reset_calendar_feed_key', { p_token: token, p_member_id: members.Ana })).feed_key;
  if (fresh === key) throw new Error('Resetting did not change the key');
  same((await getFeed(key)).status, 404, 'The old feed address after a reset');
  same((await getFeed(fresh)).status, 200, 'The new feed address after a reset');
  same((await getFeed(benKey)).status, 200, 'Ben’s feed address after Ana’s reset');
  done('After a reset the old address is 404, the new one is 200, and another member’s is untouched');

  // --- a deactivated member ------------------------------------------------------
  await rpc('save_member', { p_token: token, p_id: members.Ana, p_name: 'Ana', p_active: false });
  same((await getFeed(fresh)).status, 404, 'A deactivated member’s feed');
  await rpc('save_member', { p_token: token, p_id: members.Ana, p_name: 'Ana', p_active: true });
  same((await getFeed(fresh)).status, 200, 'A reactivated member’s feed');
  done('A deactivated member’s feed is 404 and comes back when they are reactivated');

  // --- everything else is still the app --------------------------------------------
  const home = await (await fetch(`${SITE_URL}/`)).text();
  for (const path of [`/g/${token}`, `/g/${token}/plan/session/${timed}`, `/g/${token}/settings`]) {
    for (const headers of [{}, { 'Sec-Fetch-Mode': 'navigate', Accept: 'text/html' }]) {
      const page = await fetch(`${SITE_URL}${path}`, { headers });
      same([page.status, page.headers.get('content-type')], [200, 'text/html; charset=utf-8'], `GET ${path}`);
      if ((await page.text()) !== home) throw new Error(`GET ${path} is not the app’s page`);
    }
  }
  const script = /src="(\/assets\/[^"]+\.js)"/.exec(home)?.[1];
  const asset = await fetch(`${SITE_URL}${script}`);
  if (asset.status !== 200 || !/javascript/.test(asset.headers.get('content-type') ?? '')) throw new Error(`The app’s script ${script} is not served`);
  same(await (await fetch(`${SITE_URL}/feed-config.json`)).json().then((c) => Object.keys(c)), ['supabaseUrl', 'supabaseAnonKey'], 'The build’s feed-config.json');
  done('Group links and deep links are still served by the app (the single-page fallback), and so are its script and feed-config.json');

  console.log(`\nCALENDAR FEED CHECK PASSED (${step} steps) against ${SITE_URL}`);
} catch (error) {
  console.error(`\nCALENDAR FEED CHECK FAILED after step ${step}: ${error.message}`);
  process.exitCode = 1;
}
