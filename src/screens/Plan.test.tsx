// @vitest-environment jsdom
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeGroup, type TestGroup } from '../test/harness';

/**
 * A made-up group seen on Thursday 3 December 2026. Only `Date` is faked, so
 * "today" is fixed while timers and the in-memory backend run normally.
 */
let group: TestGroup;

function climb(date: string, gym: string, climber: string | null, passes = 1, outlet: string | null = null, owner = 'Ana') {
  return group.api.saveUse(group.token, {
    gym_id: group.ids[gym],
    outlet_id: outlet ? group.ids[outlet] : null,
    owner_id: group.ids[owner],
    used_by_id: climber ? group.ids[climber] : null,
    used_on: date,
    pass_count: passes,
  });
}

const day = (name: string | RegExp) => screen.getByRole('button', { name });
const dotsIn = (button: HTMLElement) => button.querySelectorAll('.cal-dot').length;
const monthTitle = () => document.getElementById('cal-title')!;
const openPlan = async (viewer?: string) => {
  group.open('/plan', viewer);
  await screen.findByRole('heading', { name: 'Plan' });
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 3, 10, 0) });
  window.localStorage.clear();
  group = await makeGroup();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.localStorage.clear();
});

describe('Plan: the fifth tab', () => {
  it('sits between Home and History and opens the calendar', async () => {
    const user = userEvent.setup();
    group.open('');
    const tabs = within(await screen.findByRole('navigation', { name: 'Main' }));
    expect(tabs.getAllByRole('link').map((a) => a.textContent)).toEqual(['Home', 'Plan', 'History', 'Settle up', 'Settings']);
    await user.click(tabs.getByRole('link', { name: 'Plan' }));

    expect(await screen.findByRole('heading', { name: 'Plan' })).toBeInTheDocument();
    const plan = within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Plan' });
    expect(plan).toHaveAttribute('aria-current', 'page');
    expect(plan).toHaveAttribute('href', `/g/${group.token}/plan`);
  });
});

describe('Plan: the month calendar', () => {
  it('opens on the current month, Monday first, with today marked and selected', async () => {
    await openPlan();
    expect(monthTitle()).toHaveTextContent('December 2026');
    const days = within(screen.getByRole('group', { name: 'December 2026' })).getAllByRole('button');
    expect(days).toHaveLength(35);
    expect(days[0]).toHaveAccessibleName('Monday 30 November, no climbing logged');
    expect(days[0]).toHaveClass('cal-day-out');
    expect(days[1]).toHaveAccessibleName('Tuesday 1 December, no climbing logged');
    expect(days[1]).not.toHaveClass('cal-day-out');
    expect(days[34]).toHaveAccessibleName('Sunday 3 January, no climbing logged');

    const today = day('Thursday 3 December, today, no climbing logged');
    expect(today).toHaveAttribute('aria-current', 'date');
    expect(today).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByRole('button', { pressed: true })).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Thursday 3 December' })).toBeInTheDocument();
    expect(screen.getByText('Climbed', { selector: '.cal-key' })).toBeInTheDocument();
    // The legend explains both marks, and planning starts from the header.
    expect(screen.getByText('Planned', { selector: '.cal-key' })).toBeInTheDocument();
    expect(document.querySelectorAll('.cal-grid .cal-ring')).toHaveLength(0);
    expect(screen.getByRole('link', { name: 'New session' })).toHaveAttribute('href', `/g/${group.token}/plan/new?date=2026-12-03`);
    expect(screen.queryByRole('heading', { name: 'Next up' })).not.toBeInTheDocument();
  });

  it('puts a dot per gym under a day someone climbed, and names it', async () => {
    await climb('2026-12-01', 'Boulder Hall', 'Ana');
    await climb('2026-12-01', 'Boulder Hall', 'Ben');
    await climb('2026-12-01', 'Cliff Lab', 'Cho');
    await climb('2026-12-02', 'Cliff Lab', null);
    await openPlan();

    const first = day('Tuesday 1 December, climbed at Boulder Hall and Cliff Lab');
    expect(dotsIn(first)).toBe(2);
    // An outside climber counts as a day climbed.
    expect(dotsIn(day('Wednesday 2 December, climbed at Cliff Lab'))).toBe(1);
    expect(dotsIn(day('Friday 4 December, no climbing logged'))).toBe(0);
    // The dots are decoration: the name carries the meaning.
    expect(first.querySelector('.cal-dots')).toHaveAttribute('aria-hidden', 'true');
    // Each dot carries its gym's colour, the same one History shows.
    const [hall, lab] = [...first.querySelectorAll<HTMLElement>('.cal-dot')].map((d) => d.style.getPropertyValue('--gym-l'));
    expect(hall).toBe('#2F6FDE');
    expect(lab).toBe('#C2410C');
  });

  it('does not count a purchase as climbing', async () => {
    await group.api.savePurchase(group.token, {
      gym_id: group.ids['Boulder Hall'],
      outlet_id: null,
      owner_id: group.ids['Ana'],
      purchased_on: '2026-12-01',
      pass_count: 10,
      total_price_cents: 17450,
      expires_on: null,
    });
    await openPlan();
    expect(day('Tuesday 1 December, no climbing logged')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Last climbed' })).not.toBeInTheDocument();
  });

  it('shows the first two gyms and "+N" when more were climbed than fit', async () => {
    for (const name of ['Granite Co', 'Chalk Room']) {
      group.ids[name] = (await group.api.saveGym(group.token, { name, default_validity_days: null })).id;
    }
    for (const gym of ['Boulder Hall', 'Cliff Lab', 'Granite Co', 'Chalk Room']) await climb('2026-12-01', gym, 'Ana');
    await openPlan();
    const first = day('Tuesday 1 December, climbed at Boulder Hall, Cliff Lab, Granite Co and Chalk Room');
    expect(dotsIn(first)).toBe(2);
    expect(within(first).getByText('+2')).toBeInTheDocument();
  });

  it('moves between months and comes back to the current one', async () => {
    const user = userEvent.setup();
    await climb('2026-11-04', 'Boulder Hall', 'Ana');
    await climb('2026-11-17', 'Boulder Hall', 'Ana', 4, 'East');
    await openPlan();
    expect(screen.queryByRole('button', { name: 'Back to this month' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(monthTitle()).toHaveTextContent('November 2026');
    expect(within(screen.getByRole('group', { name: 'November 2026' })).getAllByRole('button')).toHaveLength(42);
    // Today is not in November, so the latest climbed day is selected.
    expect(day('Tuesday 17 November, climbed at Boulder Hall')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { name: 'Tuesday 17 November' })).toBeInTheDocument();
    expect(dotsIn(day('Wednesday 4 November, climbed at Boulder Hall'))).toBe(1);

    await user.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(monthTitle()).toHaveTextContent('October 2026');
    expect(screen.getByText('No climbing logged this month.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { pressed: true })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Back to this month' }));
    expect(monthTitle()).toHaveTextContent('December 2026');
    expect(day(/^Thursday 3 December, today/)).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: 'Next month' }));
    expect(monthTitle()).toHaveTextContent('January 2027');
    expect(day('Friday 1 January, no climbing logged')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(monthTitle()).toHaveTextContent('December 2026');
  });

  it('can be worked with the keyboard: one day takes Tab, arrows move, Enter selects', async () => {
    const user = userEvent.setup();
    await climb('2026-12-04', 'Cliff Lab', 'Ben', 1, 'Quay');
    await openPlan();
    const days = within(screen.getByRole('group', { name: 'December 2026' })).getAllByRole('button');
    expect(days.filter((d) => d.tabIndex === 0)).toHaveLength(1);

    const today = day(/^Thursday 3 December, today/);
    expect(today).toHaveAttribute('tabindex', '0');
    today.focus();
    await user.keyboard('{ArrowRight}');
    const friday = day('Friday 4 December, climbed at Cliff Lab');
    expect(friday).toHaveFocus();
    expect(friday).toHaveAttribute('aria-pressed', 'false');
    await user.keyboard('{Enter}');
    expect(friday).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { name: 'Friday 4 December' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Cliff Lab · Quay/ })).toBeInTheDocument();

    await user.keyboard('{ArrowDown}{ArrowLeft}');
    expect(day('Thursday 10 December, no climbing logged')).toHaveFocus();
    await user.keyboard('{ArrowUp}{ArrowUp}');
    expect(day('Thursday 26 November, no climbing logged')).toHaveFocus();
    expect(monthTitle()).toHaveTextContent('November 2026');
  });

  it('selecting a muted day of the next month shows that month', async () => {
    const user = userEvent.setup();
    await openPlan();
    await user.click(day('Saturday 2 January, no climbing logged'));
    expect(monthTitle()).toHaveTextContent('January 2027');
    expect(day('Saturday 2 January, no climbing logged')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { name: 'Saturday 2 January' })).toBeInTheDocument();
  });
});

describe('Plan: the selected day', () => {
  it('shows a card per gym and outlet with who climbed, and opens a single use for editing', async () => {
    const user = userEvent.setup();
    const use = await climb('2026-12-01', 'Boulder Hall', 'Ben', 4, 'East');
    await climb('2026-12-01', 'Cliff Lab', null, 2);
    await openPlan();
    expect(screen.getByText('No climbing logged on this day.')).toBeInTheDocument();

    await user.click(day('Tuesday 1 December, climbed at Boulder Hall and Cliff Lab'));
    expect(screen.getByRole('heading', { name: 'Tuesday 1 December' })).toBeInTheDocument();
    expect(screen.queryByText('No climbing logged on this day.')).not.toBeInTheDocument();

    const hall = screen.getByRole('link', { name: /Boulder Hall · East/ });
    expect(hall).toHaveTextContent('Climbed');
    expect(hall.querySelector('.stamp')).toHaveTextContent('Climbed');
    expect(hall).toHaveTextContent('Ben · 4 passes used');
    expect(hall).toHaveAttribute('href', `/g/${group.token}/use/${use.id}`);
    expect(hall.style.getPropertyValue('--gym-l')).toBe('#2F6FDE');

    const lab = screen.getByRole('link', { name: /Cliff Lab/ });
    expect(lab).toHaveTextContent('Someone outside the group · 2 passes used');

    await user.click(hall);
    expect(await screen.findByRole('heading', { name: 'Edit use' })).toBeInTheDocument();
    expect(screen.getByLabelText('Date')).toHaveValue('2026-12-01');
  });

  it('lists several people on one card and links to History when uses are grouped', async () => {
    const user = userEvent.setup();
    await climb('2026-12-03', 'Boulder Hall', 'Ana', 1, 'West');
    await climb('2026-12-03', 'Boulder Hall', 'Ben', 2, 'West');
    await climb('2026-12-03', 'Boulder Hall', 'Cho', 1, 'East');
    await openPlan();

    const cards = screen.getAllByRole('link', { name: /Boulder Hall ·/ });
    expect(cards).toHaveLength(2);
    const west = screen.getByRole('link', { name: /Boulder Hall · West/ });
    expect(west).toHaveTextContent('Ana · 1 pass used');
    expect(west).toHaveTextContent('Ben · 2 passes used');
    expect(west).toHaveTextContent('2 entries · see them in History');
    expect(west).toHaveAttribute('href', `/g/${group.token}/history`);
    expect(screen.getByRole('link', { name: /Boulder Hall · East/ })).toHaveTextContent('Cho · 1 pass used');

    await user.click(west);
    expect(await screen.findByRole('heading', { name: 'History' })).toBeInTheDocument();
  });
});

describe('Plan: last climbed', () => {
  it('lists each gym ever climbed with its latest date and how long ago, most recent first', async () => {
    group.ids['Granite Co'] = (await group.api.saveGym(group.token, { name: 'Granite Co', default_validity_days: null })).id;
    await climb('2026-10-21', 'Cliff Lab', 'Ana');
    await climb('2026-11-17', 'Boulder Hall', 'Ana');
    await climb('2026-11-04', 'Boulder Hall', 'Ben');
    await openPlan();

    const list = screen.getByRole('list');
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Boulder Hall17 Nov · 16 days ago', 'Cliff Lab21 Oct · 43 days ago']);
    expect(within(list).queryByText('Granite Co')).not.toBeInTheDocument();
  });

  it('says today and yesterday in words', async () => {
    await climb('2026-12-03', 'Cliff Lab', 'Ana');
    await climb('2026-12-02', 'Boulder Hall', 'Ana');
    await openPlan();
    expect(within(screen.getByRole('list')).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Cliff Lab3 Dec · today', 'Boulder Hall2 Dec · yesterday']);
  });

  it('is left out, with a neutral line for the day, when nothing has been logged', async () => {
    await openPlan();
    expect(screen.getByText('No climbing logged on this day.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Last climbed' })).not.toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(document.querySelectorAll('.cal-dots')).toHaveLength(0);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('Plan: the member filter', () => {
  it('defaults to Everyone and narrows dots, cards and last climbed to one member', async () => {
    const user = userEvent.setup();
    await climb('2026-12-03', 'Boulder Hall', 'Ana');
    await climb('2026-12-03', 'Cliff Lab', 'Ben', 2, 'Quay');
    await climb('2026-12-01', 'Boulder Hall', 'Ana');
    await climb('2026-11-20', 'Cliff Lab', 'Cho', 1, null, 'Ben');
    await openPlan();

    const filter = screen.getByLabelText('Person');
    expect(filter).toHaveValue('');
    expect(within(filter).getAllByRole('option').map((o) => o.textContent)).toEqual(['Everyone', 'Ana', 'Ben', 'Cho']);
    expect(dotsIn(day(/^Thursday 3 December, today, climbed at Boulder Hall and Cliff Lab$/))).toBe(2);
    // Each outlet has its own row: Cliff Lab at Quay, and Cliff Lab with no outlet named.
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Boulder Hall3 Dec · today',
      'Cliff Lab · Quay3 Dec · today',
      'Cliff Lab20 Nov · 13 days ago',
    ]);

    await user.selectOptions(filter, 'Ben');
    expect(dotsIn(day('Thursday 3 December, today, climbed at Cliff Lab'))).toBe(1);
    expect(day('Tuesday 1 December, no climbing logged')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Cliff Lab · Quay/ })).toHaveTextContent('Ben · 2 passes used');
    expect(screen.queryByRole('link', { name: /Boulder Hall/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Cliff Lab · Quay3 Dec · today']);

    // Cho climbed on Ben's pass: it is Cho's day, not Ben's.
    await user.selectOptions(filter, 'Cho');
    expect(day('Thursday 3 December, today, no climbing logged')).toBeInTheDocument();
    expect(screen.getByText('No climbing logged on this day.')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Cliff Lab20 Nov · 13 days ago']);

    await user.selectOptions(filter, 'Everyone');
    expect(screen.getAllByRole('link', { name: /Climbed/ })).toHaveLength(2);
  });
});
