// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addDays } from '../core/ledger';
import { todayISO } from '../lib/dates';
import { GYM_COLORS } from '../lib/gymColors';
import { makeGroup, type TestGroup } from '../test/harness';
import { MAX_HOLES, PunchHoles, Ticket } from './PunchCard';

const today = todayISO();
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

/** How many holes of each kind are drawn, in order of appearance. */
function holes(root: HTMLElement = document.body) {
  const all = [...root.querySelectorAll('.hole')].map((h) => h.className.replace('hole hole-', ''));
  const count = (kind: string) => all.filter((k) => k === kind).length;
  return { order: all.filter((k, i) => k !== all[i - 1]), used: count('used'), next: count('next'), left: count('left') };
}

describe('PunchHoles', () => {
  it('draws one hole per pass: used first, then left', () => {
    render(<PunchHoles total={10} left={7} />);
    expect(holes()).toEqual({ order: ['used', 'left'], used: 3, next: 0, left: 7 });
  });

  it('rings the passes about to be used, taken from the ones left', () => {
    render(<PunchHoles total={10} left={8} next={3} />);
    expect(holes()).toEqual({ order: ['used', 'next', 'left'], used: 2, next: 3, left: 5 });
  });

  it('never rings more passes than are left', () => {
    render(<PunchHoles total={4} left={2} next={5} />);
    expect(holes()).toMatchObject({ used: 2, next: 2, left: 0 });
  });

  it('is hidden from screen readers', () => {
    render(<PunchHoles total={3} left={3} />);
    expect(screen.getByTestId('punch-holes')).toHaveAttribute('aria-hidden', 'true');
  });

  it('draws nothing when no passes were ever bought', () => {
    const { container } = render(<PunchHoles total={0} left={0} />);
    expect(container).toBeEmptyDOMElement();
  });

  it(`draws holes up to ${MAX_HOLES} passes and a compact bar beyond that`, () => {
    render(<PunchHoles total={MAX_HOLES} left={100} />);
    expect(document.querySelectorAll('.hole')).toHaveLength(MAX_HOLES);
    cleanup();

    render(<PunchHoles total={MAX_HOLES + 50} left={50} />);
    expect(document.querySelectorAll('.hole')).toHaveLength(0);
    const bar = screen.getByTestId('punch-bar');
    expect(bar).toHaveAttribute('aria-hidden', 'true');
    expect(bar.firstElementChild).toHaveStyle({ width: '25%' });
  });

  it('copes with numbers that do not add up', () => {
    render(<PunchHoles total={5} left={9} />);
    expect(holes()).toMatchObject({ used: 0, left: 5 });
  });
});

describe('Ticket', () => {
  it('says the numbers in text and carries the gym colour for both themes', () => {
    const { container } = render(<Ticket color={GYM_COLORS[1]} name="Cliff Lab" total={10} left={2} sub={<div>Expires soon</div>} />);
    expect(screen.getByText('Cliff Lab')).toBeInTheDocument();
    expect(container.querySelector('.ticket-count')).toHaveTextContent('2 of 10 left');
    const ticket = container.querySelector<HTMLElement>('.ticket.gymc')!;
    expect(ticket.style.getPropertyValue('--gym-l')).toBe('#C2410C');
    expect(ticket.style.getPropertyValue('--gym-d')).toBe('#F0703A');
  });

  it('says just "0 left", with no holes, when nothing is valid', () => {
    const { container } = render(<Ticket color={GYM_COLORS[1]} name="Cliff Lab" total={0} left={0} />);
    expect(container.querySelector('.ticket-count')!.textContent).toBe('0 left');
    expect(container.querySelector('.hole')).toBeNull();
  });
});

describe('punch cards in the app', () => {
  let group: TestGroup;
  beforeEach(async () => {
    group = await makeGroup();
  });
  const buy = (owner: string, passes: number, expires: string | null = null, boughtOn = addDays(today, -60)) =>
    group.api.savePurchase(group.token, {
      gym_id: group.ids['Boulder Hall'],
      outlet_id: null,
      owner_id: group.ids[owner],
      purchased_on: boughtOn,
      pass_count: passes,
      total_price_cents: passes * 1000,
      expires_on: expires,
    });
  const use = (owner: string, passes: number) =>
    group.api.saveUse(group.token, {
      gym_id: group.ids['Boulder Hall'],
      outlet_id: null,
      owner_id: group.ids[owner],
      used_by_id: group.ids[owner],
      used_on: addDays(today, -50),
      pass_count: passes,
    });
  const ticketFor = (name: string) => screen.getByText(name, { selector: '.ticket-name' }).closest<HTMLElement>('.ticket')!;

  it('Home counts only the purchases still valid: an expired one is a note, not part of the total', async () => {
    // One batch that has since expired with a pass still in it (the uses drew
    // from it first, as it expired soonest), and one that has not been touched.
    await buy('Ana', 6, addDays(today, -10));
    await buy('Ana', 10);
    await use('Ana', 2);
    await use('Ana', 3);
    group.open('');
    await screen.findByRole('heading', { name: 'My passes' });
    const ticket = ticketFor('Boulder Hall');
    expect(ticket.querySelector('.ticket-count')!.textContent).toBe('10 of 10 left');
    expect(ticket).toHaveTextContent('1 expired unused');
    expect(holes(ticket)).toEqual({ order: ['left'], used: 0, next: 0, left: 10 });
    expect(ticket.style.getPropertyValue('--gym-l')).toBe(GYM_COLORS[0].light);
  });

  it('Home leaves a used-up purchase out of the total', async () => {
    await buy('Ana', 5);
    await use('Ana', 5);
    await buy('Ana', 10, null, addDays(today, -40));
    group.open('');
    await screen.findByRole('heading', { name: 'My passes' });
    const ticket = ticketFor('Boulder Hall');
    expect(ticket.querySelector('.ticket-count')!.textContent).toBe('10 of 10 left');
    expect(holes(ticket)).toEqual({ order: ['left'], used: 0, next: 0, left: 10 });
  });

  it('Home shows the used holes of the purchase in use', async () => {
    await buy('Ana', 10);
    await use('Ana', 3);
    group.open('');
    await screen.findByRole('heading', { name: 'My passes' });
    const ticket = ticketFor('Boulder Hall');
    expect(ticket.querySelector('.ticket-count')!.textContent).toBe('7 of 10 left');
    expect(holes(ticket)).toEqual({ order: ['used', 'left'], used: 3, next: 0, left: 7 });
  });

  it('Home says "0 left" for a gym whose purchases are all used up', async () => {
    const user = userEvent.setup();
    await buy('Ana', 5);
    await use('Ana', 5);
    group.open('');
    await user.click(await screen.findByRole('button', { name: /Show \d+ gyms? with no passes/ }));
    const ticket = ticketFor('Boulder Hall');
    expect(ticket.querySelector('.ticket-count')!.textContent).toBe('0 left');
    expect(ticket.querySelector('.hole')).toBeNull();
  });

  it('Group overview draws one ticket per gym with everyone’s passes together', async () => {
    await buy('Ana', 10);
    await buy('Ben', 5);
    await use('Ana', 3);
    group.open('/overview');
    await screen.findByRole('heading', { name: 'Group overview' });
    const ticket = ticketFor('Boulder Hall');
    expect(ticket.querySelector('.ticket-count')).toHaveTextContent('12 of 15 left');
    expect(within(ticket).getByText('Ana 7 · Ben 5')).toBeInTheDocument();
    expect(holes(ticket)).toMatchObject({ used: 3, left: 12 });
  });

  it('Log a use draws the chosen owner as a ticket and rings as many holes as the pass count', async () => {
    const user = userEvent.setup();
    await buy('Ana', 10);
    await buy('Ben', 4);
    await use('Ana', 2);
    group.open('/use');
    const chosen = await screen.findByRole('radio', { name: 'Ana · 8 left' });
    expect(chosen).toBeChecked();
    expect(holes(chosen)).toMatchObject({ used: 2, next: 1, left: 7 });

    await user.click(screen.getByRole('button', { name: 'One more pass' }));
    await user.click(screen.getByRole('button', { name: 'One more pass' }));
    expect(holes(screen.getByRole('radio', { name: 'Ana · 8 left' }))).toMatchObject({ used: 2, next: 3, left: 5 });

    // The other owner is an ordinary tile until chosen; then the ticket moves to them.
    const other = screen.getByRole('radio', { name: 'Ben · 4 left' });
    expect(other).not.toBeChecked();
    expect(holes(other)).toMatchObject({ used: 0, next: 0, left: 0 });
    await user.click(other);
    expect(screen.getByRole('radio', { name: 'Ben · 4 left' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Ana · 8 left' })).not.toBeChecked();
    expect(holes(screen.getByRole('radio', { name: 'Ben · 4 left' }))).toMatchObject({ next: 3, left: 1 });
  });

  it('gym chips carry the gym colour', async () => {
    await buy('Ana', 10);
    await group.api.saveGym(group.token, { id: group.ids['Cliff Lab'], name: 'Cliff Lab', default_validity_days: null, color: 'teal' });
    group.open('/use');
    const lab = await screen.findByRole('radio', { name: 'Cliff Lab' });
    expect(lab.style.getPropertyValue('--gym-l')).toBe('#0B7A75');
    expect(screen.getByRole('radio', { name: 'Boulder Hall' }).style.getPropertyValue('--gym-l')).toBe('#2F6FDE');
  });
});
