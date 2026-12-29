// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import type { Session } from '../core/ledger';
import type { SessionInput } from '../data/api';
import { createLocalAdapter } from '../data/localAdapter';
import { makeGroup, type TestGroup } from '../test/harness';

/**
 * Planned sessions on the screens, with a made-up group seen on Thursday
 * 3 December 2026 from a phone in Singapore (or wherever a test says).
 * Only `Date` is faked; the device's time zone is supplied here.
 */
const device = vi.hoisted(() => ({ zone: 'Asia/Singapore' }));
vi.mock('../lib/timezones', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/timezones')>()),
  deviceTimeZone: () => device.zone,
}));

let group: TestGroup;

/** A session at Boulder Hall on Saturday 5 December, 2:00 pm to 4:30 pm, unless told otherwise. */
function plan(over: Partial<SessionInput> & { by?: string; going?: string[] } = {}): Promise<Session> {
  const { by, going, ...rest } = over;
  return group.api.saveSession(group.token, {
    gym_id: group.ids['Boulder Hall'],
    outlet_id: null,
    place_name: null,
    time_zone: null,
    session_date: '2026-12-05',
    start_time: '14:00',
    end_time: '16:30',
    note: null,
    created_by: by ? group.ids[by] : null,
    going: (going ?? (by ? [by] : [])).map((name) => group.ids[name]),
    ...rest,
  });
}
const trip = (over: Partial<SessionInput> & { by?: string; going?: string[] } = {}) =>
  plan({ gym_id: null, place_name: 'Tokyo Wall', time_zone: 'Asia/Tokyo', start_time: '19:00', end_time: null, ...over });
const answer = (session: Session, member: string, status: 'going' | 'interested' | 'declined' | null) =>
  group.api.setAttendance(group.token, session.id, group.ids[member], status);
function climb(date: string, gym: string, climber: string, session?: Session) {
  return group.api.saveUse(group.token, {
    gym_id: group.ids[gym],
    outlet_id: null,
    owner_id: group.ids['Ana'],
    used_by_id: group.ids[climber],
    used_on: date,
    pass_count: 1,
    session_id: session?.id ?? null,
  });
}
/** Ana buys ten Boulder Hall passes for S$174.50 at the start of November. */
const anaBuys = () =>
  group.api.savePurchase(group.token, {
    gym_id: group.ids['Boulder Hall'],
    outlet_id: null,
    owner_id: group.ids['Ana'],
    purchased_on: '2026-11-01',
    pass_count: 10,
    total_price_cents: 17450,
    expires_on: null,
  });

const day = (name: string | RegExp) => screen.getByRole('button', { name });
const rings = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('.cal-ring')];
const dots = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('.cal-dot')];
const openPlan = async (viewer?: string) => {
  group.open('/plan', viewer);
  await screen.findByRole('heading', { name: 'Plan' });
};
const openSession = async (session: Session, viewer?: string) => {
  group.open(`/plan/session/${session.id}`, viewer);
  await screen.findByRole('heading', { name: 'Session' });
};
const whoRow = (name: string) => screen.getByText(name, { selector: '.who-name', exact: false }).closest('li')!;
const sessions = async () => (await group.data()).sessions;
const answers = async () =>
  (await group.data()).session_attendees.map((a) => `${Object.keys(group.ids).find((k) => group.ids[k] === a.member_id)}:${a.status}`);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 3, 10, 0) });
  window.localStorage.clear();
  device.zone = 'Asia/Singapore';
  group = await makeGroup();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe('Plan: planned sessions on the calendar', () => {
  it('rings a day with a planned session in the gym’s colour, and names it', async () => {
    await plan({ by: 'Ana' });
    await openPlan();

    const saturday = day('Saturday 5 December, planned at Boulder Hall');
    expect(rings(saturday)).toHaveLength(1);
    expect(dots(saturday)).toHaveLength(0);
    expect(rings(saturday)[0].style.getPropertyValue('--gym-l')).toBe('#2F6FDE');
    expect(saturday.querySelector('.cal-dots')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText('Planned', { selector: '.cal-key' })).toBeInTheDocument();
    // Today has nothing on it.
    expect(day('Thursday 3 December, today, no climbing logged')).toBeInTheDocument();
  });

  it('shows a one-time place as a grey ring with no gym colour', async () => {
    await trip({ session_date: '2026-12-08' });
    await openPlan();
    const tuesday = day('Tuesday 8 December, planned at Tokyo Wall');
    expect(rings(tuesday)).toHaveLength(1);
    expect(rings(tuesday)[0]).toHaveClass('placec');
    expect(rings(tuesday)[0].style.getPropertyValue('--gym-l')).toBe('');
  });

  it('rings every session of a day, including two at the same gym, beside a dot for climbing', async () => {
    await plan({ start_time: '09:00', end_time: null });
    await plan({ start_time: '19:00', end_time: null });
    await plan({ gym_id: group.ids['Cliff Lab'], session_date: '2026-12-03' });
    await climb('2026-12-03', 'Boulder Hall', 'Ana');
    await openPlan();

    const saturday = day('Saturday 5 December, planned at Boulder Hall');
    expect(rings(saturday).map((r) => r.style.getPropertyValue('--gym-l'))).toEqual(['#2F6FDE', '#2F6FDE']);
    const today = day('Thursday 3 December, today, climbed at Boulder Hall, planned at Cliff Lab');
    expect(dots(today).map((d) => d.style.getPropertyValue('--gym-l'))).toEqual(['#2F6FDE']);
    expect(rings(today).map((r) => r.style.getPropertyValue('--gym-l'))).toEqual(['#C2410C']);
  });

  it('shows "+N" when a day has more marks than fit', async () => {
    for (const start of ['08:00', '10:00', '12:00', '14:00']) await plan({ start_time: start, end_time: null });
    await openPlan();
    const saturday = day('Saturday 5 December, planned at Boulder Hall');
    expect(rings(saturday)).toHaveLength(2);
    expect(within(saturday).getByText('+2')).toBeInTheDocument();
  });
});

describe('Plan: the selected day', () => {
  it('lists a session card with place, a PLANNED stamp, the time and who is coming, linking to the session', async () => {
    const user = userEvent.setup();
    const session = await plan({ outlet_id: group.ids['East'], by: 'Ana' });
    await answer(session, 'Ben', 'interested');
    await answer(session, 'Cho', 'declined');
    await openPlan();
    await user.click(day('Saturday 5 December, planned at Boulder Hall'));

    expect(screen.getByRole('heading', { name: 'Saturday 5 December' })).toBeInTheDocument();
    expect(screen.queryByText('No climbing logged on this day.')).not.toBeInTheDocument();
    const section = within(screen.getByRole('region', { name: 'Saturday 5 December' }));
    const card = section.getByRole('link', { name: /Boulder Hall · East/ });
    expect(card).toHaveAttribute('href', `/g/${group.token}/plan/session/${session.id}`);
    expect(card.querySelector('.stamp')).toHaveTextContent('Planned');
    expect(card.querySelector('.stamp')).toHaveClass('stamp-outline');
    expect(card).toHaveTextContent('2:00 pm to 4:30 pm');
    expect(card).toHaveTextContent('Going: Ana · Interested: Ben');
    expect(card).not.toHaveTextContent('Cho');
    expect(card.style.getPropertyValue('--gym-l')).toBe('#2F6FDE');
    // The viewer is in the gym's own zone: no zone name, no second time.
    expect(card).not.toHaveTextContent('Singapore time');
    expect(card).not.toHaveTextContent('for you');

    await user.click(card);
    expect(await screen.findByRole('heading', { name: 'Session' })).toBeInTheDocument();
  });

  it('says "Time to be decided" for a session with just the day, and that nobody has answered', async () => {
    const user = userEvent.setup();
    await plan({ start_time: null, end_time: null });
    await openPlan();
    await user.click(day('Saturday 5 December, planned at Boulder Hall'));
    const card = within(screen.getByRole('region', { name: 'Saturday 5 December' })).getByRole('link', { name: /Boulder Hall/ });
    expect(card).toHaveTextContent('Time to be decided');
    expect(card).toHaveTextContent('Nobody has answered yet');
  });

  it('lists several sessions on one day in time order, a one-time place in grey', async () => {
    const user = userEvent.setup();
    await plan({ start_time: '19:00', end_time: null });
    await trip({ session_date: '2026-12-05', start_time: null });
    await plan({ start_time: '09:00', end_time: '11:00' });
    await openPlan();
    await user.click(day('Saturday 5 December, planned at Boulder Hall and Tokyo Wall'));

    const cards = within(screen.getByRole('region', { name: 'Saturday 5 December' })).getAllByRole('link');
    expect(cards.map((c) => c.querySelector('.row-title')!.textContent)).toEqual(['Boulder Hall Planned', 'Boulder Hall Planned', 'Tokyo Wall Planned']);
    expect(cards[0]).toHaveTextContent('9:00 am to 11:00 am');
    expect(cards[1]).toHaveTextContent('7:00 pm');
    expect(cards[2]).toHaveClass('placec');
    expect(cards[2]).toHaveTextContent('Time to be decided');
    expect(cards[2].style.getPropertyValue('--gym-l')).toBe('');
  });

  it('starts a new session on the chosen day, or today when that day has passed', async () => {
    const user = userEvent.setup();
    await openPlan();
    const link = () => screen.getByRole('link', { name: 'New session' });
    expect(link()).toHaveAttribute('href', `/g/${group.token}/plan/new?date=2026-12-03`);
    await user.click(day('Saturday 12 December, no climbing logged'));
    expect(link()).toHaveAttribute('href', `/g/${group.token}/plan/new?date=2026-12-12`);
    await user.click(day('Tuesday 1 December, no climbing logged'));
    expect(link()).toHaveAttribute('href', `/g/${group.token}/plan/new?date=2026-12-03`);
  });
});

describe('Plan: sessions and logged uses together', () => {
  it('shows uses logged from a session as part of its card, which then reads as climbed', async () => {
    const session = await plan({ session_date: '2026-12-03', by: 'Ana', going: ['Ana', 'Ben'] });
    await climb('2026-12-03', 'Boulder Hall', 'Ben', session);
    await climb('2026-12-03', 'Boulder Hall', 'Ana', session);
    await openPlan();

    const today = day('Thursday 3 December, today, climbed at Boulder Hall');
    expect(dots(today)).toHaveLength(1);
    expect(rings(today)).toHaveLength(0);
    const cards = within(screen.getByRole('region', { name: 'Thursday 3 December' })).getAllByRole('link');
    expect(cards).toHaveLength(1);
    expect(cards[0]).toHaveAttribute('href', `/g/${group.token}/plan/session/${session.id}`);
    expect(cards[0].querySelector('.stamp')).toHaveTextContent('Climbed');
    expect(cards[0].querySelector('.stamp')).not.toHaveClass('stamp-outline');
    expect(cards[0]).toHaveTextContent('Ben · 1 pass used');
    expect(cards[0]).toHaveTextContent('Ana · 1 pass used');
    expect(cards[0]).toHaveTextContent('2:00 pm to 4:30 pm');
  });

  it('keeps a morning and an evening visit to the same gym apart', async () => {
    const morning = await plan({ session_date: '2026-12-03', start_time: '09:00', end_time: null });
    const evening = await plan({ session_date: '2026-12-03', start_time: '19:00', end_time: null });
    await climb('2026-12-03', 'Boulder Hall', 'Ana', morning);
    await climb('2026-12-03', 'Boulder Hall', 'Ben', evening);
    await climb('2026-12-03', 'Boulder Hall', 'Cho');
    await openPlan();

    const cards = within(screen.getByRole('region', { name: 'Thursday 3 December' })).getAllByRole('link');
    expect(cards).toHaveLength(3);
    expect(cards[0]).toHaveTextContent('9:00 am');
    expect(cards[0]).toHaveTextContent('Ana · 1 pass used');
    expect(cards[0]).not.toHaveTextContent('Ben');
    expect(cards[1]).toHaveTextContent('7:00 pm');
    expect(cards[1]).toHaveTextContent('Ben · 1 pass used');
    // Cho's use was not logged from either session, and two sessions match: it stays on its own.
    expect(cards[2]).toHaveTextContent('Cho · 1 pass used');
    expect(cards[2]).toHaveAttribute('href', expect.stringContaining('/use/'));
    expect(cards[2]).not.toHaveClass('session-card');
    // One gym, one dot.
    expect(dots(day('Thursday 3 December, today, climbed at Boulder Hall'))).toHaveLength(1);
  });

  it('puts an unlinked use under the day’s only session at that gym', async () => {
    const session = await plan({ session_date: '2026-12-03' });
    await climb('2026-12-03', 'Boulder Hall', 'Cho');
    await climb('2026-12-03', 'Cliff Lab', 'Ben');
    await openPlan();
    const cards = within(screen.getByRole('region', { name: 'Thursday 3 December' })).getAllByRole('link');
    expect(cards).toHaveLength(2);
    expect(cards[0]).toHaveAttribute('href', `/g/${group.token}/plan/session/${session.id}`);
    expect(cards[0]).toHaveTextContent('Climbed');
    expect(cards[0]).toHaveTextContent('Cho · 1 pass used');
    expect(cards[1]).toHaveTextContent('Cliff Lab');
    expect(cards[1]).toHaveTextContent('Ben · 1 pass used');
  });

  it('keeps a past gym session with nothing logged visible, stamped NOT LOGGED, still as a ring', async () => {
    const user = userEvent.setup();
    await plan({ session_date: '2026-12-01', by: 'Ana' });
    await openPlan();
    const tuesday = day('Tuesday 1 December, planned at Boulder Hall');
    expect(rings(tuesday)).toHaveLength(1);
    expect(dots(tuesday)).toHaveLength(0);
    await user.click(tuesday);
    const card = within(screen.getByRole('region', { name: 'Tuesday 1 December' })).getByRole('link');
    expect(card.querySelector('.stamp')).toHaveTextContent('Not logged');
    expect(card).toHaveTextContent('Nothing logged yet. Open it to log who climbed.');
    expect(card).toHaveTextContent('Going: Ana');
  });

  it('counts a past one-time place as climbed for those marked going: a grey dot', async () => {
    const user = userEvent.setup();
    await trip({ session_date: '2026-12-01', by: 'Ana', going: ['Ana', 'Ben'] });
    await openPlan();
    const tuesday = day('Tuesday 1 December, climbed at Tokyo Wall');
    expect(rings(tuesday)).toHaveLength(0);
    expect(dots(tuesday)).toHaveLength(1);
    expect(dots(tuesday)[0]).toHaveClass('placec');
    await user.click(tuesday);
    const card = within(screen.getByRole('region', { name: 'Tuesday 1 December' })).getByRole('link');
    expect(card.querySelector('.stamp')).toHaveTextContent('Climbed');
    expect(card).toHaveTextContent('Going: Ana, Ben');
    // No gym, so nothing joins "Last climbed".
    expect(screen.queryByRole('heading', { name: 'Last climbed' })).not.toBeInTheDocument();
  });
});

describe('Plan: next up', () => {
  it('lists upcoming sessions from today, soonest first, with day, time and who is going', async () => {
    const later = await plan({ gym_id: group.ids['Cliff Lab'], outlet_id: group.ids['Quay'], session_date: '2026-12-19', start_time: '19:30', end_time: null, by: 'Ben' });
    await plan({ by: 'Ana', going: ['Ana', 'Cho'] });
    await plan({ session_date: '2026-12-01' });
    await plan({ session_date: '2026-12-08', start_time: null, end_time: null });
    await answer(later, 'Cho', 'interested');
    await openPlan();

    const next = within(screen.getByRole('region', { name: 'Next up' }));
    const rows = next.getAllByRole('link');
    expect(rows.map((r) => r.textContent)).toEqual([
      'Boulder HallSat 5 Dec · 2:00 pm to 4:30 pm · 2 going',
      'Boulder HallTue 8 Dec · time to be decided · no answers yet',
      'Cliff Lab · QuaySat 19 Dec · 7:30 pm · 1 going · 1 interested',
    ]);
    expect(rows[2]).toHaveAttribute('href', `/g/${group.token}/plan/session/${later.id}`);
    expect(rows[2].style.getPropertyValue('--gym-l')).toBe('#C2410C');
  });

  it('is left out when nothing is coming up', async () => {
    await plan({ session_date: '2026-12-01' });
    await openPlan();
    expect(screen.queryByRole('heading', { name: 'Next up' })).not.toBeInTheDocument();
  });

  it('excludes sessions already shown on the selected day and adds a chevron affordance on navigable rows', async () => {
    const user = userEvent.setup();
    await plan({ by: 'Ana', going: ['Ana', 'Cho'] });
    await plan({ session_date: '2026-12-08', start_time: null, end_time: null });
    await openPlan();

    expect(within(screen.getByRole('region', { name: 'Next up' })).getAllByRole('link')).toHaveLength(2);
    await user.click(day('Saturday 5 December, planned at Boulder Hall'));

    const dayRegion = within(screen.getByRole('region', { name: 'Saturday 5 December' }));
    const dayLink = dayRegion.getByRole('link');
    expect(dayLink.querySelector('.chevron')).toHaveAttribute('aria-hidden', 'true');

    const nextLinks = within(screen.getByRole('region', { name: 'Next up' })).getAllByRole('link');
    expect(nextLinks).toHaveLength(1);
    expect(nextLinks[0]).toHaveTextContent('Tue 8 Dec');
    expect(nextLinks[0].querySelector('.chevron')).toHaveAttribute('aria-hidden', 'true');
  });

  it('omits Next up when the selected day holds the only upcoming session', async () => {
    const user = userEvent.setup();
    await plan({ session_date: '2026-12-05', by: 'Ana' });
    await openPlan();
    expect(screen.getByRole('heading', { name: 'Next up' })).toBeInTheDocument();

    await user.click(day('Saturday 5 December, planned at Boulder Hall'));
    expect(screen.queryByRole('heading', { name: 'Next up' })).not.toBeInTheDocument();
  });
});

describe('Plan: the People chips and sessions', () => {
  const chip = (name: string) => within(screen.getByRole('group', { name: 'People' })).getByRole('button', { name });
  /** Leaves just these people switched on. */
  const showOnly = async (user: ReturnType<typeof userEvent.setup>, ...names: string[]) => {
    for (const name of ['Ana', 'Ben', 'Cho']) {
      if ((chip(name).getAttribute('aria-pressed') === 'true') !== names.includes(name)) await user.click(chip(name));
    }
  };

  it('keeps the sessions the selected people are going to or interested in', async () => {
    const user = userEvent.setup();
    const first = await plan({ by: 'Ana' });
    await answer(first, 'Ben', 'interested');
    await answer(first, 'Cho', 'declined');
    await plan({ gym_id: group.ids['Cliff Lab'], session_date: '2026-12-12', by: 'Ben' });
    await openPlan();
    expect(within(screen.getByRole('region', { name: 'Next up' })).getAllByRole('link')).toHaveLength(2);

    await showOnly(user, 'Ana');
    expect(day('Saturday 5 December, planned at Boulder Hall')).toBeInTheDocument();
    expect(day('Saturday 12 December, no climbing logged')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Next up' })).getAllByRole('link')).toHaveLength(1);

    await showOnly(user, 'Ben');
    expect(day('Saturday 5 December, planned at Boulder Hall')).toBeInTheDocument();
    expect(day('Saturday 12 December, planned at Cliff Lab')).toBeInTheDocument();

    // Cho said they can't go to the first and has not answered the second.
    await showOnly(user, 'Cho');
    expect(day('Saturday 5 December, no climbing logged')).toBeInTheDocument();
    expect(day('Saturday 12 December, no climbing logged')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Next up' })).not.toBeInTheDocument();

    // Two people: a session either of them is going to or interested in.
    await showOnly(user, 'Ana', 'Cho');
    expect(day('Saturday 5 December, planned at Boulder Hall')).toBeInTheDocument();
    expect(day('Saturday 12 December, no climbing logged')).toBeInTheDocument();
    await showOnly(user, 'Ben', 'Cho');
    expect(within(screen.getByRole('region', { name: 'Next up' })).getAllByRole('link')).toHaveLength(2);
  });

  it('shows a session nobody has answered while everyone is on, and only then', async () => {
    const user = userEvent.setup();
    await plan({ session_date: '2026-12-08' });
    await openPlan();
    expect(day('Tuesday 8 December, planned at Boulder Hall')).toBeInTheDocument();

    await user.click(chip('Cho'));
    expect(day('Tuesday 8 December, no climbing logged')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'All' }));
    expect(day('Tuesday 8 December, planned at Boulder Hall')).toBeInTheDocument();
  });

  it('lists only the selected people’s climbing on a session card, and keeps its status', async () => {
    const user = userEvent.setup();
    const past = await plan({ session_date: '2026-12-01', by: 'Ana', going: ['Ana', 'Ben'] });
    await climb('2026-12-01', 'Boulder Hall', 'Ana', past);
    await climb('2026-12-01', 'Boulder Hall', 'Cho', past);
    await openPlan();
    await user.click(day('Tuesday 1 December, climbed at Boulder Hall'));
    const card = () => screen.getByRole('link', { name: /Boulder Hall/ });
    expect(card()).toHaveTextContent('Ana · 1 pass used');
    expect(card()).toHaveTextContent('Cho · 1 pass used');

    await showOnly(user, 'Ana', 'Ben');
    expect(card()).toHaveTextContent('Ana · 1 pass used');
    expect(card()).not.toHaveTextContent('Cho · 1 pass used');

    // Ben was going but did not climb: the session is still Climbed, not "not logged".
    await showOnly(user, 'Ben');
    expect(card().querySelector('.stamp')).toHaveTextContent('Climbed');
    expect(card()).not.toHaveTextContent('pass used');
    expect(card()).not.toHaveTextContent('Nothing logged yet');
  });
});

describe('Times and time zones on the screens', () => {
  it('shows the place’s time first and the viewer’s as well when the gym is in another zone', async () => {
    const user = userEvent.setup();
    await group.api.saveGym(group.token, { id: group.ids['Cliff Lab'], name: 'Cliff Lab', default_validity_days: null, time_zone: 'Asia/Tokyo' });
    const session = await plan({ gym_id: group.ids['Cliff Lab'], session_date: '2026-12-19', start_time: '19:00', end_time: null });
    await openPlan();
    expect(within(screen.getByRole('region', { name: 'Next up' })).getByRole('link')).toHaveTextContent('Sat 19 Dec · 7:00 pm Tokyo time · no answers yet');
    await user.click(day('Saturday 19 December, planned at Cliff Lab'));
    const card = within(screen.getByRole('region', { name: 'Saturday 19 December' })).getByRole('link');
    expect(card).toHaveTextContent('7:00 pm · Tokyo time');
    expect(card).toHaveTextContent('That is 6:00 pm for you in Singapore.');

    cleanup();
    await openSession(session);
    const where = screen.getByRole('region', { name: 'Where and when' });
    expect(where).toHaveTextContent('7:00 pm · Tokyo time');
    expect(where).toHaveTextContent('That is 6:00 pm for you in Singapore.');
  });

  it('shows no second line to someone whose device is in the place’s zone', async () => {
    device.zone = 'Asia/Tokyo';
    const session = await trip({ session_date: '2026-12-19' });
    await openSession(session);
    const where = screen.getByRole('region', { name: 'Where and when' });
    expect(where).toHaveTextContent('7:00 pm · Tokyo time');
    expect(where).not.toHaveTextContent('for you');
  });

  it('says the date when the viewer’s date is not the session’s', async () => {
    const session = await trip({ place_name: 'Brooklyn Boulders', time_zone: 'America/New_York', session_date: '2026-12-19', end_time: '21:00' });
    await openSession(session);
    const where = screen.getByRole('region', { name: 'Where and when' });
    expect(where).toHaveTextContent('Saturday 19 December 2026');
    expect(where).toHaveTextContent('7:00 pm to 9:00 pm · New York time');
    expect(where).toHaveTextContent('That is 8:00 am to 10:00 am on Sunday 20 December for you in Singapore.');
  });

  it('a gym with no zone of its own follows the group’s, and changing the group’s changes the conversion', async () => {
    const session = await plan({ end_time: null });
    await openSession(session);
    expect(screen.getByRole('region', { name: 'Where and when' })).toHaveTextContent('2:00 pm · Singapore time');
    expect(screen.getByRole('region', { name: 'Where and when' })).not.toHaveTextContent('for you');

    cleanup();
    await group.api.setGroupTimeZone(group.token, 'Asia/Kolkata');
    await openSession(session);
    const where = screen.getByRole('region', { name: 'Where and when' });
    expect(where).toHaveTextContent('2:00 pm · Kolkata time');
    expect(where).toHaveTextContent('That is 4:30 pm for you in Singapore.');
  });
});

describe('The session screen', () => {
  it('shows where and when, the note, everyone’s answer and how many passes those coming have left', async () => {
    await anaBuys();
    const session = await plan({ outlet_id: group.ids['East'], note: 'Top rope first, then dinner', by: 'Ana' });
    await answer(session, 'Ben', 'interested');
    await openSession(session, 'Ana');

    const where = screen.getByRole('region', { name: 'Where and when' });
    expect(where).toHaveTextContent('Boulder Hall · East');
    expect(where.querySelector('.stamp')).toHaveTextContent('Planned');
    expect(where).toHaveTextContent('Saturday 5 December 2026');
    expect(where).toHaveTextContent('2:00 pm to 4:30 pm · Singapore time');
    expect(where).toHaveTextContent('“Top rope first, then dinner”');
    expect(where.style.getPropertyValue('--gym-l')).toBe('#2F6FDE');

    const who = within(screen.getByRole('region', { name: 'Who is coming' }));
    expect(who.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Ana (you)Going', 'BenInterested', 'Chono answer yet']);
    expect(whoRow('Ana').querySelector('.stamp')).not.toHaveClass('stamp-outline');
    expect(whoRow('Ben').querySelector('.stamp')).toHaveClass('stamp-outline');
    expect(who.getByText('Boulder Hall passes: Ana 10 left · Ben 0 left')).toBeInTheDocument();
    // Not the day yet: nothing to log. The calendar and chat actions are always there.
    expect(screen.queryByRole('heading', { name: 'Log uses' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add to my calendar' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', { name: 'Share to chat' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back' })).toHaveAttribute('href', `/g/${group.token}/plan`);
  });

  it('the three answer buttons act for the viewer, and tapping the current answer clears it', async () => {
    const user = userEvent.setup();
    const session = await plan({ by: 'Ana' });
    await openSession(session, 'Ben');
    const button = (name: string) => within(screen.getByRole('group', { name: 'Your answer' })).getByRole('button', { name });
    expect(within(screen.getByRole('group', { name: 'Your answer' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['Going', 'Interested', 'Can’t go']);
    expect(whoRow('Ben')).toHaveTextContent('Ben (you)no answer yet');
    for (const name of ['Going', 'Interested', 'Can’t go']) expect(button(name)).toHaveAttribute('aria-pressed', 'false');

    await user.click(button('Interested'));
    await waitFor(() => expect(button('Interested')).toHaveAttribute('aria-pressed', 'true'));
    expect(whoRow('Ben')).toHaveTextContent('Interested');
    expect(await answers()).toEqual(['Ana:going', 'Ben:interested']);

    await user.click(button('Going'));
    await waitFor(() => expect(button('Going')).toHaveAttribute('aria-pressed', 'true'));
    expect(button('Interested')).toHaveAttribute('aria-pressed', 'false');
    expect(await answers()).toEqual(['Ana:going', 'Ben:going']);

    await user.click(button('Can’t go'));
    await waitFor(() => expect(whoRow('Ben')).toHaveTextContent('can’t go'));
    expect(await answers()).toEqual(['Ana:going', 'Ben:declined']);

    await user.click(button('Can’t go'));
    await waitFor(() => expect(whoRow('Ben')).toHaveTextContent('no answer yet'));
    expect(await answers()).toEqual(['Ana:going']);
    // Nobody else's answer moved.
    expect(whoRow('Ana')).toHaveTextContent('Going');
  });

  it('a different member answers for themselves on their own device', async () => {
    const user = userEvent.setup();
    const session = await plan({ by: 'Ana' });
    await openSession(session, 'Cho');
    await user.click(screen.getByRole('button', { name: 'Going' }));
    await waitFor(() => expect(whoRow('Cho')).toHaveTextContent('Cho (you)Going'));
    expect(await answers()).toEqual(['Ana:going', 'Cho:going']);
  });

  it('lists an inactive member only if they answered', async () => {
    const session = await plan({ by: 'Ana', going: ['Ana', 'Ben'] });
    await group.api.saveMember(group.token, { id: group.ids['Ben'], name: 'Ben', active: false });
    await group.api.saveMember(group.token, { id: group.ids['Cho'], name: 'Cho', active: false });
    await openSession(session);
    const who = within(screen.getByRole('region', { name: 'Who is coming' }));
    expect(who.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Ana (you)Going', 'BenGoing']);
  });

  it('from the session’s day, offers "Log use" per person going, which opens Log a use filled in and comes back', async () => {
    const user = userEvent.setup();
    await anaBuys();
    const session = await plan({ session_date: '2026-12-03', outlet_id: group.ids['West'], by: 'Ana', going: ['Ana', 'Ben'] });
    await answer(session, 'Cho', 'interested');
    await openSession(session, 'Ana');

    const log = within(screen.getByRole('region', { name: 'Log uses' }));
    expect(log.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['AnaLog use', 'BenLog use']);
    await user.click(log.getByRole('link', { name: 'Log use for Ben' }));

    expect(await screen.findByRole('heading', { name: 'Log a use' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Boulder Hall' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'West' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Ben' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Ana · 10 left' })).toBeChecked();
    expect(screen.getByLabelText('Date')).toHaveValue('2026-12-03');
    expect(screen.getByText('Part of the session planned at Boulder Hall · West on 3 Dec 2026.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', `/g/${group.token}/plan/session/${session.id}`);

    await user.click(screen.getByRole('button', { name: 'Save use' }));
    expect(await screen.findByRole('heading', { name: 'Session' })).toBeInTheDocument();
    const uses = (await group.data()).uses;
    expect(uses).toHaveLength(1);
    expect(uses[0]).toMatchObject({ session_id: session.id, used_by_id: group.ids['Ben'], owner_id: group.ids['Ana'], used_on: '2026-12-03' });

    // Ben now shows as logged, linking to that use; Ana can still be logged.
    const after = within(screen.getByRole('region', { name: 'Log uses' }));
    expect(after.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['AnaLog use', 'Ben1 pass logged']);
    expect(after.getByRole('link', { name: '1 pass logged' })).toHaveAttribute('href', `/g/${group.token}/use/${uses[0].id}`);
    expect(screen.getByRole('region', { name: 'Where and when' }).querySelector('.stamp')).toHaveTextContent('Climbed');
    expect(screen.getByText('Boulder Hall passes: Ana 9 left · Ben 0 left · Cho 0 left')).toBeInTheDocument();
  });

  it('counts a visit on a pass from outside the group as climbed, and says "Visit logged"', async () => {
    const session = await plan({ session_date: '2026-12-03', by: 'Ana', going: ['Ana', 'Ben'] });
    const visit = await group.api.saveUse(group.token, {
      gym_id: group.ids['Boulder Hall'],
      outlet_id: null,
      owner_id: null,
      used_by_id: group.ids['Ben'],
      used_on: '2026-12-03',
      pass_count: 1,
      session_id: session.id,
    });
    await openSession(session, 'Ana');
    const log = within(screen.getByRole('region', { name: 'Log uses' }));
    expect(log.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['AnaLog use', 'BenVisit logged']);
    expect(log.getByRole('link', { name: 'Visit logged' })).toHaveAttribute('href', `/g/${group.token}/use/${visit.id}`);
    expect(screen.getByRole('region', { name: 'Where and when' }).querySelector('.stamp')).toHaveTextContent('Climbed');
  });

  it('stamps a past gym session with nothing logged NOT LOGGED and says how to log it', async () => {
    const session = await plan({ session_date: '2026-12-01', by: 'Ana' });
    await openSession(session);
    expect(screen.getByRole('region', { name: 'Where and when' }).querySelector('.stamp')).toHaveTextContent('Not logged');
    expect(screen.getByRole('status')).toHaveTextContent('Nothing has been logged for this session. If people climbed, log a use for each of them below.');
    expect(within(screen.getByRole('region', { name: 'Log uses' })).getByRole('link', { name: 'Log use for Ana' })).toHaveAttribute(
      'href',
      expect.stringContaining(`session=${session.id}`),
    );
  });

  it('shows a use by someone who was not marked going, and tells an empty going list what to do', async () => {
    const session = await plan({ session_date: '2026-12-03' });
    await openSession(session);
    expect(within(screen.getByRole('region', { name: 'Log uses' })).getByText(/Nobody is marked Going/)).toBeInTheDocument();
    cleanup();
    await climb('2026-12-03', 'Boulder Hall', 'Cho', session);
    await openSession(session);
    expect(within(screen.getByRole('region', { name: 'Log uses' })).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Cho1 pass logged']);
  });

  it('a one-time place has no passes line and nothing to log, and says why', async () => {
    const session = await trip({ session_date: '2026-12-03', by: 'Ana' });
    await openSession(session);
    const where = screen.getByRole('region', { name: 'Where and when' });
    expect(where).toHaveClass('placec');
    expect(where).toHaveTextContent('Tokyo Wall');
    expect(screen.queryByRole('heading', { name: 'Log uses' })).not.toBeInTheDocument();
    expect(screen.queryByText(/passes:/)).not.toBeInTheDocument();
    expect(screen.getByText(/A one-time place: there are no passes to log for it\./)).toBeInTheDocument();
  });

  it('cancels a session after a confirm: answers go, logged uses stay unlinked', async () => {
    const user = userEvent.setup();
    const session = await plan({ session_date: '2026-12-03', by: 'Ana' });
    const kept = await plan({ gym_id: group.ids['Cliff Lab'], by: 'Ben' });
    await climb('2026-12-03', 'Boulder Hall', 'Ana', session);
    await openSession(session);

    await user.click(screen.getByRole('button', { name: 'Cancel session' }));
    const firstDialog = screen.getByRole('alertdialog', { name: 'Cancel this session?' });
    expect(firstDialog).toHaveTextContent('Everyone’s answers are removed. Uses already logged stay in History.');
    await user.click(within(firstDialog).getByRole('button', { name: 'Keep' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(await sessions()).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: 'Cancel session' }));
    const secondDialog = screen.getByRole('alertdialog', { name: 'Cancel this session?' });
    await user.click(within(secondDialog).getByRole('button', { name: 'Cancel session' }));
    expect(await screen.findByRole('heading', { name: 'Plan' })).toBeInTheDocument();
    expect((await sessions()).map((s) => s.id)).toEqual([kept.id]);
    expect(await answers()).toEqual(['Ben:going']);
    const uses = (await group.data()).uses;
    expect(uses).toHaveLength(1);
    expect(uses[0].session_id ?? null).toBeNull();
    // The use is now a climb of its own on that day.
    const card = within(screen.getByRole('region', { name: 'Thursday 3 December' })).getByRole('link');
    expect(card).toHaveTextContent('Boulder Hall Climbed');
    expect(card).toHaveAttribute('href', `/g/${group.token}/use/${uses[0].id}`);
  });

  it('says so when the session no longer exists', async () => {
    group.open('/plan/session/not-a-session');
    expect(await screen.findByRole('heading', { name: 'Session not found' })).toBeInTheDocument();
    expect(screen.getByText('This session no longer exists. Someone may have cancelled it.')).toBeInTheDocument();
  });

  it('asks someone with no name picked to pick one before answering', async () => {
    const session = await plan({ by: 'Ana' });
    render(
      <MemoryRouter initialEntries={[`/g/${group.token}/plan/session/${session.id}`]}>
        <App api={group.api} />
      </MemoryRouter>,
    );
    await screen.findByRole('heading', { name: 'Session' });
    expect(screen.getByText('Pick your name on Home first, so the app knows whose answer this is.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Going' })).not.toBeInTheDocument();
  });
});

describe('New session', () => {
  const openNew = async (query = '', viewer?: string) => {
    group.open(`/plan/new${query}`, viewer);
    await screen.findByRole('heading', { name: 'New session' });
  };
  const gymChoice = () => within(screen.getByRole('radiogroup', { name: 'Gym' }));
  const going = () => within(screen.getByRole('group', { name: 'Who is going so far' }));
  const setTime = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const save = () => screen.getByRole('button', { name: 'Save session' });

  it('offers every gym in its colour plus "Somewhere else", the date from the calendar, and the creator going', async () => {
    await openNew('?date=2026-12-19');
    expect(gymChoice().getAllByRole('radio').map((r) => r.textContent)).toEqual(['Boulder Hall', 'Cliff Lab', 'Somewhere else']);
    expect(gymChoice().getByRole('radio', { name: 'Boulder Hall' }).style.getPropertyValue('--gym-l')).toBe('#2F6FDE');
    expect(gymChoice().queryByRole('radio', { checked: true })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Date')).toHaveValue('2026-12-19');
    expect(screen.getByLabelText('Starts')).toHaveValue('19:00');
    expect(screen.getByLabelText('Ends (optional)')).toHaveValue('');
    expect(going().getAllByRole('button').map((b) => `${b.textContent}:${b.getAttribute('aria-pressed')}`)).toEqual(['Ana:true', 'Ben:false', 'Cho:false']);
    expect(screen.getByText('You are marked as going. Others can answer for themselves later.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Place name')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Time zone')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', `/g/${group.token}/plan`);
  });

  it('saves a timed session at a gym and outlet, with others marked going, and opens it', async () => {
    const user = userEvent.setup();
    await openNew('?date=2026-12-05', 'Ana');
    await user.click(gymChoice().getByRole('radio', { name: 'Boulder Hall' }));
    await user.click(within(screen.getByRole('radiogroup', { name: 'Outlet' })).getByRole('radio', { name: 'East' }));
    setTime('Starts', '14:00');
    setTime('Ends (optional)', '16:30');
    expect(screen.getByRole('status')).toHaveTextContent('Singapore time2:00 pm to 4:30 pm');
    expect(screen.getByRole('status')).toHaveTextContent('Times are the gym’s local time.');
    expect(screen.getByRole('status')).not.toHaveTextContent('for you');
    await user.type(screen.getByLabelText('Note (optional)'), 'Dinner after');
    await user.click(going().getByRole('button', { name: 'Cho' }));
    await user.click(save());

    expect(await screen.findByRole('heading', { name: 'Session' })).toBeInTheDocument();
    const saved = await sessions();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      gym_id: group.ids['Boulder Hall'],
      outlet_id: group.ids['East'],
      place_name: null,
      time_zone: null,
      session_date: '2026-12-05',
      start_time: '14:00',
      end_time: '16:30',
      note: 'Dinner after',
      created_by: group.ids['Ana'],
    });
    expect(await answers()).toEqual(['Ana:going', 'Cho:going']);
    expect(screen.getByRole('region', { name: 'Where and when' })).toHaveTextContent('Boulder Hall · East');
    // Nothing was added to the gyms.
    expect((await group.data()).gyms.map((g) => g.name)).toEqual(['Boulder Hall', 'Cliff Lab']);
  });

  it('saves a session with just the day', async () => {
    const user = userEvent.setup();
    await openNew('?date=2026-12-06');
    await user.click(gymChoice().getByRole('radio', { name: 'Cliff Lab' }));
    const dayOnly = screen.getByRole('button', { name: 'Just the day, time to be decided' });
    expect(dayOnly).toHaveAttribute('aria-pressed', 'false');
    await user.click(dayOnly);
    expect(dayOnly).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByLabelText('Starts')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    await user.click(save());

    await screen.findByRole('heading', { name: 'Session' });
    expect((await sessions())[0]).toMatchObject({ gym_id: group.ids['Cliff Lab'], outlet_id: null, session_date: '2026-12-06', start_time: null, end_time: null });
    expect(screen.getByRole('region', { name: 'Where and when' })).toHaveTextContent('Time to be decided');
  });

  it('the creator can take themselves off the going list', async () => {
    const user = userEvent.setup();
    await openNew();
    await user.click(gymChoice().getByRole('radio', { name: 'Cliff Lab' }));
    await user.click(going().getByRole('button', { name: 'Ana' }));
    expect(screen.queryByText(/You are marked as going/)).not.toBeInTheDocument();
    await user.click(going().getByRole('button', { name: 'Ben' }));
    await user.click(save());
    await screen.findByRole('heading', { name: 'Session' });
    expect(await answers()).toEqual(['Ben:going']);
    expect((await sessions())[0].created_by).toBe(group.ids['Ana']);
  });

  it('"Somewhere else" asks for a place name and a time zone, and shows what the time is for the viewer', async () => {
    const user = userEvent.setup();
    await openNew('?date=2026-12-19');
    await user.click(gymChoice().getByRole('radio', { name: 'Somewhere else' }));
    expect(screen.queryByRole('radiogroup', { name: 'Outlet' })).not.toBeInTheDocument();
    const zone = screen.getByLabelText('Time zone');
    // It starts on the group's zone, with the common zones first.
    expect(zone).toHaveValue('Asia/Singapore');
    expect(within(zone).getAllByRole('option')[0]).toHaveTextContent('Singapore (Asia/Singapore)');
    expect(within(zone).getAllByRole('option').length).toBeGreaterThan(300);

    await user.type(screen.getByLabelText('Place name'), 'Tokyo Wall');
    await user.selectOptions(zone, 'Asia/Tokyo');
    setTime('Ends (optional)', '21:30');
    const note = screen.getByRole('status');
    expect(note.querySelector('.stamp')).toHaveTextContent('Tokyo time');
    expect(note).toHaveTextContent('7:00 pm to 9:30 pm');
    expect(note).toHaveTextContent('Times are the place’s local time. That is 6:00 pm to 8:30 pm for you in Singapore.');

    // A zone where the viewer's date is the next day.
    await user.selectOptions(zone, 'America/New_York');
    expect(screen.getByRole('status')).toHaveTextContent('That is 8:00 am to 10:30 am on Sunday 20 December for you in Singapore.');

    await user.selectOptions(zone, 'Asia/Tokyo');
    await user.click(save());
    await screen.findByRole('heading', { name: 'Session' });
    expect((await sessions())[0]).toMatchObject({
      gym_id: null,
      outlet_id: null,
      place_name: 'Tokyo Wall',
      time_zone: 'Asia/Tokyo',
      session_date: '2026-12-19',
      start_time: '19:00',
      end_time: '21:30',
    });
    expect((await group.data()).gyms).toHaveLength(2);
  });

  it('a gym abroad uses its own zone in the note', async () => {
    const user = userEvent.setup();
    await group.api.saveGym(group.token, { id: group.ids['Cliff Lab'], name: 'Cliff Lab', default_validity_days: null, time_zone: 'Asia/Tokyo' });
    await openNew('?date=2026-12-19');
    await user.click(gymChoice().getByRole('radio', { name: 'Cliff Lab' }));
    expect(screen.getByRole('status')).toHaveTextContent('Tokyo time7:00 pm');
    expect(screen.getByRole('status')).toHaveTextContent('Times are the gym’s local time. That is 6:00 pm for you in Singapore.');
    await user.click(gymChoice().getByRole('radio', { name: 'Boulder Hall' }));
    expect(screen.getByRole('status')).toHaveTextContent('Singapore time7:00 pm');
    expect(screen.getByRole('status')).not.toHaveTextContent('for you');
  });

  it('explains what is missing instead of saving', async () => {
    const user = userEvent.setup();
    await openNew();
    await user.click(save());
    expect(screen.getByText('Choose a gym, or “Somewhere else”.')).toHaveAttribute('role', 'alert');

    await user.click(gymChoice().getByRole('radio', { name: 'Somewhere else' }));
    await user.click(save());
    expect(screen.queryByText('Choose a gym, or “Somewhere else”.')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Place name')).toHaveAccessibleDescription('Enter the name of the place.');

    await user.type(screen.getByLabelText('Place name'), 'Tokyo Wall');
    setTime('Ends (optional)', '18:00');
    await user.click(save());
    expect(screen.getByLabelText('Ends (optional)')).toHaveAccessibleDescription('The end time must be after the start time.');
    setTime('Ends (optional)', '19:00');
    await user.click(save());
    expect(screen.getByLabelText('Ends (optional)')).toHaveAccessibleDescription('The end time must be after the start time.');

    setTime('Ends (optional)', '');
    setTime('Starts', '');
    await user.click(save());
    expect(screen.getByLabelText('Starts')).toHaveAccessibleDescription('Enter a start time, or choose “Just the day”.');

    setTime('Starts', '19:00');
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '' } });
    await user.click(save());
    expect(screen.getByLabelText('Date')).toHaveAccessibleDescription('Enter the date.');
    expect(await sessions()).toEqual([]);
    expect(screen.getByRole('heading', { name: 'New session' })).toBeInTheDocument();
  });

  it('with one gym, starts on it', async () => {
    await group.api.deleteGym(group.token, group.ids['Cliff Lab']);
    await openNew();
    expect(gymChoice().getByRole('radio', { name: 'Boulder Hall' })).toBeChecked();
  });
});

describe('Edit session', () => {
  it('opens filled in, without the going list, and saves changes without touching answers', async () => {
    const user = userEvent.setup();
    const session = await plan({ outlet_id: group.ids['East'], note: 'Old note', by: 'Ana', going: ['Ana', 'Ben'] });
    await openSession(session);
    await user.click(screen.getByRole('link', { name: 'Edit session' }));

    expect(await screen.findByRole('heading', { name: 'Edit session' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Boulder Hall' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'East' })).toBeChecked();
    expect(screen.getByLabelText('Date')).toHaveValue('2026-12-05');
    expect(screen.getByLabelText('Starts')).toHaveValue('14:00');
    expect(screen.getByLabelText('Ends (optional)')).toHaveValue('16:30');
    expect(screen.getByLabelText('Note (optional)')).toHaveValue('Old note');
    expect(screen.queryByText('Who is going so far')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', `/g/${group.token}/plan/session/${session.id}`);

    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-06' } });
    fireEvent.change(screen.getByLabelText('Ends (optional)'), { target: { value: '' } });
    await user.click(screen.getByRole('radio', { name: 'Not decided' }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByRole('heading', { name: 'Session' })).toBeInTheDocument();
    expect((await sessions())[0]).toMatchObject({ id: session.id, session_date: '2026-12-06', start_time: '14:00', end_time: null, outlet_id: null, note: 'Old note', created_by: group.ids['Ana'] });
    expect(await answers()).toEqual(['Ana:going', 'Ben:going']);
  });

  it('opens a day-only session with "Just the day" on, and a one-time place with its name and zone', async () => {
    const session = await trip({ start_time: null });
    group.open(`/plan/session/${session.id}/edit`);
    await screen.findByRole('heading', { name: 'Edit session' });
    expect(screen.getByRole('radio', { name: 'Somewhere else' })).toBeChecked();
    expect(screen.getByLabelText('Place name')).toHaveValue('Tokyo Wall');
    expect(screen.getByLabelText('Time zone')).toHaveValue('Asia/Tokyo');
    expect(screen.getByRole('button', { name: 'Just the day, time to be decided' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('explains why a session with uses logged cannot move to another gym', async () => {
    const user = userEvent.setup();
    const session = await plan({ session_date: '2026-12-03' });
    await climb('2026-12-03', 'Boulder Hall', 'Ana', session);
    group.open(`/plan/session/${session.id}/edit`);
    await screen.findByRole('heading', { name: 'Edit session' });
    await user.click(screen.getByRole('radio', { name: 'Cliff Lab' }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Uses are already logged for this session, so it can’t be moved to another gym or place.');
    expect((await sessions())[0].gym_id).toBe(group.ids['Boulder Hall']);
  });
});

describe('Log a use and sessions', () => {
  it('keeps the link when a use logged from a session is edited', async () => {
    const user = userEvent.setup();
    await anaBuys();
    const session = await plan({ session_date: '2026-12-03' });
    const use = await climb('2026-12-03', 'Boulder Hall', 'Ben', session);
    group.open(`/use/${use.id}`);
    await screen.findByRole('heading', { name: 'Edit use' });
    expect(screen.getByText('Part of the session planned at Boulder Hall on 3 Dec 2026.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'One more pass' }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    // Editing goes back to History, as it always has.
    expect(await screen.findByRole('heading', { name: 'History' })).toBeInTheDocument();
    expect((await group.data()).uses[0]).toMatchObject({ id: use.id, pass_count: 2, session_id: session.id });
  });

  it('takes a use out of its session when it is moved to another gym', async () => {
    const user = userEvent.setup();
    await anaBuys();
    await group.api.savePurchase(group.token, {
      gym_id: group.ids['Cliff Lab'],
      outlet_id: null,
      owner_id: group.ids['Ana'],
      purchased_on: '2026-11-01',
      pass_count: 5,
      total_price_cents: null,
      expires_on: null,
    });
    const session = await plan({ session_date: '2026-12-03' });
    const use = await climb('2026-12-03', 'Boulder Hall', 'Ana', session);
    group.open(`/use/${use.id}`);
    await screen.findByRole('heading', { name: 'Edit use' });
    await user.click(screen.getByRole('radio', { name: 'Cliff Lab' }));
    expect(screen.getByText(/At another gym, it is saved on its own\./)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByRole('heading', { name: 'History' });
    const saved = (await group.data()).uses[0];
    expect(saved.gym_id).toBe(group.ids['Cliff Lab']);
    expect(saved.session_id ?? null).toBeNull();
  });

  it('a use logged the ordinary way has no session, says nothing about one, and returns Home', async () => {
    const user = userEvent.setup();
    await anaBuys();
    await plan({ session_date: '2026-12-03' });
    group.open('/use');
    await screen.findByRole('heading', { name: 'Log a use' });
    expect(screen.queryByText(/session/i)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', `/g/${group.token}`);
    await user.click(screen.getByRole('button', { name: 'Save use' }));
    expect(await screen.findByRole('heading', { name: 'My passes' })).toBeInTheDocument();
    expect((await group.data()).uses[0].session_id ?? null).toBeNull();
  });

  it('ignores a session link that is not a gym session of this group', async () => {
    await anaBuys();
    const place = await trip({ session_date: '2026-12-03' });
    group.open(`/use?session=${place.id}&gym=${group.ids['Boulder Hall']}`);
    await screen.findByRole('heading', { name: 'Log a use' });
    expect(screen.queryByText(/session/i)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', `/g/${group.token}`);
  });
});

describe('Settings and the gym form: time zones', () => {
  it('Settings shows the group’s time zone, says what changing it does, and saves a change', async () => {
    const user = userEvent.setup();
    group.open('/settings');
    const zone = await screen.findByLabelText('Group time zone');
    expect(zone).toHaveValue('Asia/Singapore');
    expect(zone).toBeEnabled();
    expect(screen.getByText(/Changing it changes how the times of sessions already planned convert for anyone in another zone\./)).toBeInTheDocument();
    await user.selectOptions(zone, 'Europe/London');
    await waitFor(async () => expect((await group.data()).group.time_zone).toBe('Europe/London'));
    await waitFor(() => expect(screen.getByLabelText('Group time zone')).toHaveValue('Europe/London'));
    // The currency choice beside it is untouched.
    expect(screen.getByLabelText('Main currency')).toHaveValue('SGD');
  });

  it('a new gym starts on the group’s time zone and can be given its own', async () => {
    const user = userEvent.setup();
    group.open('/settings/gym/new');
    const zone = await screen.findByLabelText('Time zone');
    expect(zone).toHaveValue('');
    expect(within(zone).getAllByRole('option')[0]).toHaveTextContent('Group time zone (Singapore)');
    expect(screen.getByText(/Times of sessions planned here are Singapore time, the group’s\./)).toBeInTheDocument();
    await user.type(screen.getByLabelText('Gym name'), 'Tokyo Wall');
    await user.selectOptions(zone, 'Asia/Tokyo');
    expect(screen.getByText(/Times of sessions planned here are Tokyo time\./)).toBeInTheDocument();
    expect(screen.getByText(/Changing this changes how the times of sessions already planned here convert/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save gym' }));
    await screen.findByRole('heading', { name: 'Settings' });
    expect((await group.data()).gyms.find((g) => g.name === 'Tokyo Wall')?.time_zone).toBe('Asia/Tokyo');
  });

  it('editing a gym shows its zone, and "Group time zone" puts it back', async () => {
    const user = userEvent.setup();
    await group.api.saveGym(group.token, { id: group.ids['Cliff Lab'], name: 'Cliff Lab', default_validity_days: null, time_zone: 'Asia/Tokyo' });
    group.open(`/settings/gym/${group.ids['Cliff Lab']}`);
    const zone = await screen.findByLabelText('Time zone');
    expect(zone).toHaveValue('Asia/Tokyo');
    await user.selectOptions(zone, '');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByRole('heading', { name: 'Settings' });
    expect((await group.data()).gyms.find((g) => g.name === 'Cliff Lab')?.time_zone).toBeNull();
  });

  it('saving a gym without touching the zone leaves it alone', async () => {
    const user = userEvent.setup();
    group.open(`/settings/gym/${group.ids['Boulder Hall']}`);
    await user.clear(await screen.findByLabelText('Gym name'));
    await user.type(screen.getByLabelText('Gym name'), 'Boulder Hall 2');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByRole('heading', { name: 'Settings' });
    expect((await group.data()).gyms[0]).toMatchObject({ name: 'Boulder Hall 2', time_zone: null });
  });
});

describe('Starting a group', () => {
  const start = async (name: string) => {
    const user = userEvent.setup();
    const api = createLocalAdapter();
    const createGroup = vi.spyOn(api, 'createGroup');
    render(
      <MemoryRouter initialEntries={['/']}>
        <App api={api} />
      </MemoryRouter>,
    );
    await user.type(await screen.findByLabelText('Group name'), name);
    await user.type(screen.getByLabelText('Person 1'), 'Emi');
    await user.click(screen.getByRole('button', { name: 'Create group' }));
    await screen.findByText(`${name} is ready`, { exact: false });
    return (await createGroup.mock.results[0].value) as { share_token: string; time_zone?: string };
  };

  it('gives the new group the creator’s device time zone', async () => {
    device.zone = 'Asia/Tokyo';
    expect((await start('Tokyo Climbers')).time_zone).toBe('Asia/Tokyo');
  });

  it('uses Asia/Singapore for a device in Singapore', async () => {
    expect((await start('Home Climbers')).time_zone).toBe('Asia/Singapore');
  });
});
