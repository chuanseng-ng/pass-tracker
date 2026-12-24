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
/** The selected day or days of the calendar (the People chips are pressed buttons too). */
const pressedDays = () => within(document.querySelector<HTMLElement>('.cal-grid')!).queryAllByRole('button', { pressed: true });
const people = () => within(screen.getByRole('group', { name: 'People' }));
const chip = (name: string) => people().getByRole('button', { name });
/** The buttons in the People group, with "(off)" after a person who is switched off. */
const chips = () => people().getAllByRole('button').map((b) => `${b.textContent}${b.getAttribute('aria-pressed') === 'false' ? ' (off)' : ''}`);
const grid = () => screen.getByRole('table', { name: 'Last climbed' });
/** The grid's body as text: the place, its date line, then a cell per person. */
const gridRows = () => [...grid().querySelectorAll('tbody tr')].map((tr) => [...tr.children].map((cell) => cell.textContent));
const gridColumns = () => within(grid()).getAllByRole('columnheader').map((th) => th.querySelector('.visually-hidden')?.textContent ?? th.textContent);
/** A cell of the grid: a tick for someone who was at the place's latest climb, nothing to see otherwise. */
const YES = '✓climbed';
const NO = 'not there';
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
    expect(pressedDays()).toHaveLength(1);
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
    // Someone outside the group climbing is not shown on Plan.
    expect(dotsIn(day('Wednesday 2 December, no climbing logged'))).toBe(0);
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
    expect(pressedDays()).toHaveLength(0);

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
    await climb('2026-12-01', 'Cliff Lab', 'Cho', 2);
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
    expect(lab).toHaveTextContent('Cho · 2 passes used');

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

    expect(gridColumns()).toEqual(['Place', 'Ana', 'Ben', 'Cho']);
    expect(gridRows()).toEqual([
      ['Boulder Hall17 Nov · 16 days ago', YES, NO, NO],
      ['Cliff Lab21 Oct · 43 days ago', YES, NO, NO],
    ]);
    expect(within(grid()).queryByText('Granite Co')).not.toBeInTheDocument();
    expect(screen.getByText('A tick marks who climbed on each place’s latest day.')).toBeInTheDocument();
    // Each place carries its gym's colour dot.
    const dots = [...grid().querySelectorAll<HTMLElement>('tbody th')].map((th) => th.style.getPropertyValue('--gym-l'));
    expect(dots).toEqual(['#2F6FDE', '#C2410C']);
  });

  it('says today and yesterday in words', async () => {
    await climb('2026-12-03', 'Cliff Lab', 'Ana');
    await climb('2026-12-02', 'Boulder Hall', 'Ana');
    await openPlan();
    expect(gridRows().map((row) => row[0])).toEqual(['Cliff Lab3 Dec · today', 'Boulder Hall2 Dec · yesterday']);
  });

  it('ticks who climbed on each place’s latest day, whatever was used before, and leaves out the future', async () => {
    await climb('2026-11-04', 'Boulder Hall', 'Ana', 1, 'East');
    await climb('2026-11-17', 'Boulder Hall', 'Ana', 3, 'East');
    await climb('2026-11-17', 'Boulder Hall', 'Ana', 1, 'East');
    await climb('2026-11-17', 'Boulder Hall', 'Ben', 2, 'East');
    await climb('2026-11-10', 'Boulder Hall', 'Ben');
    await climb('2026-12-20', 'Boulder Hall', 'Cho', 1, 'East');
    await climb('2026-12-21', 'Cliff Lab', 'Cho');
    await openPlan();

    expect(gridRows()).toEqual([
      ['Boulder Hall · East17 Nov · 16 days ago', YES, YES, NO],
      ['Boulder Hall10 Nov · 23 days ago', NO, YES, NO],
    ]);
  });

  it('is a real table: a caption from its heading, column and row headers, and each cell spelled out', async () => {
    await climb('2026-11-04', 'Boulder Hall', 'Ana', 1, 'East');
    await climb('2026-11-17', 'Boulder Hall', 'Ana', 1, 'East');
    await climb('2026-10-21', 'Cliff Lab', 'Ben');
    await openPlan();

    const table = grid();
    expect(table.tagName).toBe('TABLE');
    expect(table).toHaveAccessibleDescription('A tick marks who climbed on each place’s latest day.');
    expect(within(screen.getByRole('region', { name: 'Last climbed' })).getByRole('heading', { name: 'Last climbed' })).toBeInTheDocument();
    const columns = within(table).getAllByRole('columnheader');
    expect(columns.map((th) => th.getAttribute('scope'))).toEqual(['col', 'col', 'col', 'col']);
    expect(columns.map((th) => th.getAttribute('title'))).toEqual([null, 'Ana', 'Ben', 'Cho']);
    const rows = within(table).getAllByRole('rowheader');
    expect(rows).toHaveLength(2);
    expect(rows.every((th) => th.getAttribute('scope') === 'row')).toBe(true);
    expect(rows[0]).toHaveTextContent('Boulder Hall · East');
    expect(within(table).getAllByRole('row')).toHaveLength(3);

    const cells = within(within(table).getAllByRole('row')[1]).getAllByRole('cell');
    expect(cells.map((td) => td.getAttribute('title'))).toEqual(['Ana: climbed 17 Nov', 'Ben: not there 17 Nov', 'Cho: not there 17 Nov']);
    // A tick to the eye and a word to a screen reader; an empty cell still says "not there".
    expect(cells[0]).toHaveClass('visits-there');
    expect(cells[0].querySelector('[aria-hidden="true"]')).toHaveTextContent('✓');
    expect(within(cells[0]).getByText('climbed')).toHaveClass('visually-hidden');
    expect(cells[1]).not.toHaveClass('visits-there');
    expect(cells[1].querySelector('[aria-hidden="true"]')).toBeNull();
    expect(within(cells[1]).getByText('not there')).toHaveClass('visually-hidden');
    // The card scrolls sideways when there are many people, so the keyboard can reach it.
    expect(table.parentElement).toHaveAttribute('tabindex', '0');
    expect(table.parentElement).toHaveAccessibleName('Last climbed');
  });

  it('heads a column with a shortened name when it is long, keeping the full one for assistive tech', async () => {
    const long = await group.api.saveMember(group.token, { name: 'Bartholomew Jones' });
    group.ids[long.name] = long.id;
    await climb('2026-11-17', 'Boulder Hall', 'Bartholomew Jones');
    await openPlan();
    const column = within(grid()).getByRole('columnheader', { name: 'Bartholomew Jones' });
    expect(column.querySelector('[aria-hidden="true"]')).toHaveTextContent('Barthol…');
    expect(column).toHaveAttribute('title', 'Bartholomew Jones');
  });

  it('is left out, with a neutral line for the day, when nothing has been logged', async () => {
    await openPlan();
    expect(screen.getByText('No climbing logged on this day.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Last climbed' })).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(document.querySelectorAll('.cal-dots')).toHaveLength(0);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('Plan: the People chips', () => {
  /** Ana and Ben today, Ana on Tuesday, and Cho at Cliff Lab on Ben's pass in November. */
  const someClimbing = async () => {
    await climb('2026-12-03', 'Boulder Hall', 'Ana');
    await climb('2026-12-03', 'Cliff Lab', 'Ben', 2, 'Quay');
    await climb('2026-12-01', 'Boulder Hall', 'Ana');
    await climb('2026-11-20', 'Cliff Lab', 'Cho', 1, null, 'Ben');
  };

  it('has everyone switched on to begin with, which shows everything as before', async () => {
    await someClimbing();
    await openPlan();

    expect(chips()).toEqual(['Ana', 'Ben', 'Cho']);
    expect(people().getAllByRole('button').every((b) => b.classList.contains('chip'))).toBe(true);
    // Independent on/off buttons, not a pick-one group.
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Person')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'All' })).not.toBeInTheDocument();
    expect(screen.queryByText('Pick at least one person.')).not.toBeInTheDocument();

    expect(dotsIn(day(/^Thursday 3 December, today, climbed at Boulder Hall and Cliff Lab$/))).toBe(2);
    expect(screen.getAllByRole('link', { name: /Climbed/ })).toHaveLength(2);
    // Each outlet has its own row: Cliff Lab at Quay, and Cliff Lab with no outlet named.
    expect(gridColumns()).toEqual(['Place', 'Ana', 'Ben', 'Cho']);
    expect(gridRows()).toEqual([
      ['Boulder Hall3 Dec · today', YES, NO, NO],
      ['Cliff Lab · Quay3 Dec · today', NO, YES, NO],
      ['Cliff Lab20 Nov · 13 days ago', NO, NO, YES],
    ]);
  });

  it('switching one person off drops their dots, cards, rows and column', async () => {
    const user = userEvent.setup();
    await someClimbing();
    await openPlan();

    await user.click(chip('Ana'));
    expect(chips()).toEqual(['Ana (off)', 'Ben', 'Cho', 'All']);
    expect(dotsIn(day('Thursday 3 December, today, climbed at Cliff Lab'))).toBe(1);
    expect(day('Tuesday 1 December, no climbing logged')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Cliff Lab · Quay/ })).toHaveTextContent('Ben · 2 passes used');
    expect(screen.queryByRole('link', { name: /Boulder Hall/ })).not.toBeInTheDocument();
    expect(gridColumns()).toEqual(['Place', 'Ben', 'Cho']);
    expect(gridRows()).toEqual([
      ['Cliff Lab · Quay3 Dec · today', YES, NO],
      ['Cliff Lab20 Nov · 13 days ago', NO, YES],
    ]);

    // Tapping again switches them back on.
    await user.click(chip('Ana'));
    expect(chips()).toEqual(['Ana', 'Ben', 'Cho']);
    expect(gridRows()).toHaveLength(3);
  });

  it('narrows everything to one person, going by who climbed and not whose pass it was', async () => {
    const user = userEvent.setup();
    await someClimbing();
    await openPlan();

    await user.click(chip('Ana'));
    await user.click(chip('Cho'));
    expect(dotsIn(day('Thursday 3 December, today, climbed at Cliff Lab'))).toBe(1);
    expect(gridRows()).toEqual([['Cliff Lab · Quay3 Dec · today', YES]]);

    // Cho climbed on Ben's pass: it is Cho's day, not Ben's.
    await user.click(chip('Ben'));
    await user.click(chip('Cho'));
    expect(chips()).toEqual(['Ana (off)', 'Ben (off)', 'Cho', 'All']);
    expect(day('Thursday 3 December, today, no climbing logged')).toBeInTheDocument();
    expect(screen.getByText('No climbing logged on this day.')).toBeInTheDocument();
    expect(gridRows()).toEqual([['Cliff Lab20 Nov · 13 days ago', YES]]);
  });

  it('compares two people side by side, showing a place only one of them has been to', async () => {
    const user = userEvent.setup();
    await climb('2026-11-04', 'Boulder Hall', 'Ana', 1, 'East');
    await climb('2026-11-17', 'Boulder Hall', 'Ana', 1, 'East');
    await climb('2026-11-10', 'Boulder Hall', 'Ben', 1, 'East');
    await climb('2026-11-25', 'Cliff Lab', 'Ben', 1, 'Quay');
    await climb('2026-11-28', 'Boulder Hall', 'Cho', 1, 'West');
    await openPlan();
    expect(gridRows()).toHaveLength(3);

    await user.click(chip('Cho'));
    expect(gridColumns()).toEqual(['Place', 'Ana', 'Ben']);
    // Cho's place is gone, and each row's date is the latest among Ana and Ben.
    expect(gridRows()).toEqual([
      ['Cliff Lab · Quay25 Nov · 8 days ago', NO, YES],
      ['Boulder Hall · East17 Nov · 16 days ago', YES, NO],
    ]);
    const quay = within(within(grid()).getByRole('row', { name: /Cliff Lab · Quay/ })).getAllByRole('cell');
    expect(quay.map((td) => td.getAttribute('title'))).toEqual(['Ana: not there 25 Nov', 'Ben: climbed 25 Nov']);
    expect(quay[0]).not.toHaveClass('visits-there');
    expect(quay[1]).toHaveClass('visits-there');
    // Ben climbed at East too, but a week before its latest day, so he has no tick there.
    const east = within(within(grid()).getByRole('row', { name: /Boulder Hall · East/ })).getAllByRole('cell');
    expect(east.map((td) => td.getAttribute('title'))).toEqual(['Ana: climbed 17 Nov', 'Ben: not there 17 Nov']);
  });

  it('"All" switches everyone back on and then goes away', async () => {
    const user = userEvent.setup();
    await someClimbing();
    await openPlan();
    await user.click(chip('Ana'));
    await user.click(chip('Ben'));
    expect(gridColumns()).toEqual(['Place', 'Cho']);

    await user.click(screen.getByRole('button', { name: 'All' }));
    expect(chips()).toEqual(['Ana', 'Ben', 'Cho']);
    expect(screen.queryByRole('button', { name: 'All' })).not.toBeInTheDocument();
    expect(dotsIn(day(/^Thursday 3 December, today, climbed at Boulder Hall and Cliff Lab$/))).toBe(2);
    expect(gridColumns()).toEqual(['Place', 'Ana', 'Ben', 'Cho']);
    expect(gridRows()).toHaveLength(3);
  });

  it('with nobody switched on, asks for a person and shows an empty calendar and no grid', async () => {
    const user = userEvent.setup();
    await someClimbing();
    await openPlan();
    for (const name of ['Ana', 'Ben', 'Cho']) await user.click(chip(name));

    expect(chips()).toEqual(['Ana (off)', 'Ben (off)', 'Cho (off)', 'All']);
    expect(screen.getByRole('status')).toHaveTextContent('Pick at least one person.');
    expect(document.querySelectorAll('.cal-dots')).toHaveLength(0);
    expect(day('Thursday 3 December, today, no climbing logged')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('No climbing logged on this day.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Last climbed' })).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await user.click(chip('Ben'));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(gridRows()).toEqual([['Cliff Lab · Quay3 Dec · today', YES]]);
  });

  it('shows a member’s visit on a pass from outside the group: a dot, a card and a tick', async () => {
    const user = userEvent.setup();
    await climb('2026-11-17', 'Boulder Hall', 'Ana');
    await group.api.saveUse(group.token, {
      gym_id: group.ids['Boulder Hall'],
      outlet_id: null,
      owner_id: null,
      used_by_id: group.ids['Ben'],
      used_on: '2026-12-01',
      pass_count: 1,
    });
    await openPlan();

    await user.click(day('Tuesday 1 December, climbed at Boulder Hall'));
    expect(screen.getByRole('link', { name: /Boulder Hall/ })).toHaveTextContent('Ben · outside pass');
    expect(gridRows()).toEqual([['Boulder Hall1 Dec · 2 days ago', NO, YES, NO]]);
  });

  it('has no chip for someone outside the group, and shows none of their climbing', async () => {
    const user = userEvent.setup();
    await climb('2026-11-17', 'Boulder Hall', 'Ana');
    await climb('2026-11-17', 'Boulder Hall', null);
    await climb('2026-12-01', 'Boulder Hall', null, 3);
    await climb('2026-12-02', 'Cliff Lab', null, 2);
    await openPlan();

    expect(chips()).toEqual(['Ana', 'Ben', 'Cho']);
    expect(screen.queryByRole('button', { name: /Outside/ })).not.toBeInTheDocument();
    // No dot or card for their days, with everyone on or with some switched off.
    expect(day('Tuesday 1 December, no climbing logged')).toBeInTheDocument();
    expect(day('Wednesday 2 December, no climbing logged')).toBeInTheDocument();
    await user.click(day('Wednesday 2 December, no climbing logged'));
    expect(screen.getByText('No climbing logged on this day.')).toBeInTheDocument();
    expect(screen.queryByText(/outside the group/i)).not.toBeInTheDocument();
    // "Last climbed" has no column for them, and their later days do not set a place's date.
    expect(gridColumns()).toEqual(['Place', 'Ana', 'Ben', 'Cho']);
    expect(gridRows()).toEqual([['Boulder Hall17 Nov · 16 days ago', YES, NO, NO]]);

    await user.click(chip('Ben'));
    expect(day('Wednesday 2 December, no climbing logged')).toBeInTheDocument();
    expect(gridRows()).toEqual([['Boulder Hall17 Nov · 16 days ago', YES, NO]]);
  });

  it('lists only the members on a card they share with someone outside the group', async () => {
    const user = userEvent.setup();
    await climb('2026-12-01', 'Boulder Hall', 'Ben', 1);
    await climb('2026-12-01', 'Boulder Hall', null, 2);
    await openPlan();
    await user.click(day('Tuesday 1 December, climbed at Boulder Hall'));
    const hall = screen.getByRole('link', { name: /Boulder Hall/ });
    expect(hall).toHaveTextContent('Ben · 1 pass used');
    expect(hall).not.toHaveTextContent(/outside the group/i);
  });

  it('keeps a former member who climbed or answered a session, and leaves out one who did neither', async () => {
    for (const name of ['Dev', 'Eli', 'Fay']) group.ids[name] = (await group.api.saveMember(group.token, { name })).id;
    await climb('2026-11-17', 'Boulder Hall', 'Dev');
    await group.api.saveSession(group.token, {
      gym_id: group.ids['Cliff Lab'],
      outlet_id: null,
      place_name: null,
      time_zone: null,
      session_date: '2026-12-05',
      start_time: null,
      end_time: null,
      note: null,
      created_by: group.ids['Ana'],
      going: [group.ids['Eli']],
    });
    for (const name of ['Dev', 'Eli', 'Fay']) await group.api.saveMember(group.token, { id: group.ids[name], name, active: false });
    await openPlan();

    expect(chips()).toEqual(['Ana', 'Ben', 'Cho', 'Dev', 'Eli']);
    expect(gridRows()).toEqual([['Boulder Hall17 Nov · 16 days ago', NO, NO, NO, YES, NO]]);
  });

  it('is not kept between visits: everyone is on again when Plan is reopened', async () => {
    const user = userEvent.setup();
    await someClimbing();
    await openPlan();
    await user.click(chip('Ana'));
    expect(chips()).toContain('Ana (off)');
    cleanup();
    await openPlan();
    expect(chips()).toEqual(['Ana', 'Ben', 'Cho']);
  });
});
