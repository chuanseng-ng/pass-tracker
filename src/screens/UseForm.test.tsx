// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as ledgerModule from '../core/ledger';
import { addDays } from '../core/ledger';
import { todayISO } from '../lib/dates';
import { makeGroup, type TestGroup } from '../test/harness';

const today = todayISO();
const lastMonth = addDays(today, -30);
let group: TestGroup;

/** Ana buys Boulder Hall passes a month ago; priced unless `price` is null. */
function anaBuys(passes: number, price: number | null = passes * 1745, gym = 'Boulder Hall') {
  return group.api.savePurchase(group.token, {
    gym_id: group.ids[gym],
    outlet_id: null,
    owner_id: group.ids['Ana'],
    purchased_on: lastMonth,
    pass_count: passes,
    total_price_cents: price,
    expires_on: null,
  });
}

const radio = (name: string) => screen.getByRole('radio', { name });
const saveButton = () => screen.getByRole('button', { name: 'Save use' });

beforeEach(async () => {
  group = await makeGroup();
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe('Log a use', () => {
  it('offers only members who hold passes at the gym, with their remaining count', async () => {
    await anaBuys(10);
    group.open('/use');
    expect(await screen.findByRole('radio', { name: 'Ana · 10 left' })).toBeChecked();
    expect(screen.queryByRole('radio', { name: /^Ben ·/ })).not.toBeInTheDocument();
    expect(screen.getByText(/Ben and Cho have no Boulder Hall passes/)).toBeInTheDocument();
    // Everyone can be the climber.
    expect(radio('Ben')).toBeInTheDocument();
    expect(radio('Cho')).toBeInTheDocument();
  });

  it('defaults to today, one pass, and the viewer as the climber', async () => {
    await anaBuys(10);
    group.open('/use');
    await screen.findByRole('heading', { name: 'Log a use' });
    expect(screen.getByLabelText('Date')).toHaveValue(today);
    expect(within(screen.getByRole('group', { name: 'Passes' })).getByText('1')).toBeInTheDocument();
    expect(radio('Ana')).toBeChecked();
    expect(screen.getByRole('status')).toHaveTextContent('Ana is using their own pass. Nobody owes anything.');
  });

  it('shows what the climber will owe, and updates it as the count changes', async () => {
    const user = userEvent.setup();
    await anaBuys(10);
    group.open('/use');
    await user.click(await screen.findByRole('radio', { name: 'Ben' }));
    expect(screen.getByRole('status')).toHaveTextContent('Ben will owe Ana S$17.45 for this pass.');
    await user.click(screen.getByRole('button', { name: 'One more pass' }));
    expect(screen.getByRole('status')).toHaveTextContent('Ben will owe Ana S$34.90 for these 2 passes.');
    await user.click(screen.getByRole('button', { name: 'One fewer pass' }));
    expect(screen.getByRole('status')).toHaveTextContent('Ben will owe Ana S$17.45 for this pass.');
    expect(screen.getByRole('button', { name: 'One fewer pass' })).toBeDisabled();
  });

  it('says so when the batch has no price yet', async () => {
    const user = userEvent.setup();
    await anaBuys(4, null);
    group.open('/use');
    await user.click(await screen.findByRole('radio', { name: 'Ben' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Ben will owe Ana for this pass, but the price of that batch isn’t set yet',
    );
    expect(saveButton()).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('saves the use and goes back to Home', async () => {
    const user = userEvent.setup();
    await anaBuys(10);
    group.open('/use');
    await user.click(await screen.findByRole('radio', { name: 'West' }));
    await user.click(radio('Cho'));
    await user.click(screen.getByRole('button', { name: 'One more pass' }));
    await user.click(saveButton());

    expect(await screen.findByRole('heading', { name: 'My passes' })).toBeInTheDocument();
    const { uses } = await group.data();
    expect(uses).toHaveLength(1);
    expect(uses[0]).toMatchObject({
      gym_id: group.ids['Boulder Hall'],
      outlet_id: group.ids['West'],
      owner_id: group.ids['Ana'],
      used_by_id: group.ids['Cho'],
      used_on: today,
      pass_count: 2,
    });
    expect(screen.getByText('from Cho')).toBeInTheDocument();
  });

  it('blocks a use for more passes than the owner has, and says why', async () => {
    const user = userEvent.setup();
    await anaBuys(2);
    group.open('/use');
    await screen.findByRole('radio', { name: 'Ana · 2 left' });
    await user.click(screen.getByRole('button', { name: 'One more pass' }));
    expect(saveButton()).not.toHaveAttribute('aria-disabled', 'true');
    await user.click(screen.getByRole('button', { name: 'One more pass' }));

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Ana has only 2 Boulder Hall passes available on',
    );
    expect(screen.getByRole('alert')).toHaveTextContent('so 3 passes can’t be logged');
    expect(saveButton()).toHaveAttribute('aria-disabled', 'true');
    await user.click(saveButton());
    expect((await group.data()).uses).toHaveLength(0);
    expect(screen.getByRole('heading', { name: 'Log a use' })).toBeInTheDocument();
  });

  it('blocks a use dated before the passes were bought', async () => {
    await anaBuys(5);
    group.open('/use');
    await screen.findByRole('radio', { name: 'Ana · 5 left' });
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: addDays(lastMonth, -1) } });
    expect(screen.getByRole('alert')).toHaveTextContent('Ana has no Boulder Hall passes available on');
    expect(saveButton()).toHaveAttribute('aria-disabled', 'true');
  });

  it('cannot save when nobody holds passes at the gym any more', async () => {
    await anaBuys(1);
    await group.api.saveUse(group.token, {
      gym_id: group.ids['Boulder Hall'],
      outlet_id: null,
      owner_id: group.ids['Ana'],
      used_by_id: group.ids['Ben'],
      used_on: today,
      pass_count: 1,
    });
    // Ana has nothing left today, so start from a link that preselects her.
    group.open(`/use?owner=${group.ids['Ana']}`);
    await screen.findByRole('heading', { name: 'Log a use' });
    expect(screen.getByText('Nobody has Boulder Hall passes right now.')).toBeInTheDocument();
    expect(saveButton()).toHaveAttribute('aria-disabled', 'true');
  });

  it('asks for an owner when multiple others hold passes and the viewer holds none', async () => {
    const user = userEvent.setup();
    await anaBuys(3);
    await group.api.savePurchase(group.token, {
      gym_id: group.ids['Boulder Hall'],
      outlet_id: null,
      owner_id: group.ids['Cho'],
      purchased_on: lastMonth,
      pass_count: 5,
      total_price_cents: 10000,
      expires_on: null,
    });
    group.open('/use', 'Ben');
    expect(await screen.findByRole('radio', { name: 'Ana · 3 left' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Cho · 5 left' })).not.toBeChecked();
    expect(screen.getByRole('alert')).toHaveTextContent('Choose whose pass was used.');
    expect(saveButton()).toHaveAttribute('aria-disabled', 'true');
    await user.click(radio('Ana · 3 left'));
    expect(screen.getByRole('status')).toHaveTextContent('Ben will owe Ana S$17.45 for this pass.');
  });

  it('auto-selects the sole pass holder, spans Outside the group full-width, and uses natural list grammar', async () => {
    await anaBuys(3);
    group.open('/use', 'Ben');
    expect(await screen.findByRole('radio', { name: 'Ana · 3 left' })).toBeChecked();
    expect(saveButton()).toHaveAttribute('aria-disabled', 'false');
    expect(screen.getByRole('status')).toHaveTextContent('Ben will owe Ana S$17.45 for this pass.');

    expect(screen.getByRole('radio', { name: 'Outside the group' })).toHaveClass('chip-full');
    expect(screen.getByText(/Ben and Cho have no Boulder Hall passes\./)).toBeInTheDocument();
  });

  it('offers a new purchase that comes back to this form', async () => {
    group.open('/use');
    await screen.findByRole('heading', { name: 'Log a use' });
    expect(screen.getByText('Nobody has Boulder Hall passes right now.')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'New purchase: buy passes and use them now' });
    expect(link.getAttribute('href')).toContain('/purchase?return=use');
    expect(link.getAttribute('href')).toContain(`gym=${group.ids['Boulder Hall']}`);
  });

  it('pre-fills gym, outlet and owner from the viewer’s last entry', async () => {
    await anaBuys(10);
    await anaBuys(6, 12000, 'Cliff Lab');
    await group.api.saveUse(group.token, {
      gym_id: group.ids['Cliff Lab'],
      outlet_id: group.ids['Quay'],
      owner_id: group.ids['Ana'],
      used_by_id: group.ids['Ana'],
      used_on: lastMonth,
      pass_count: 1,
    });
    group.open('/use');
    expect(await screen.findByRole('radio', { name: 'Cliff Lab' })).toBeChecked();
    expect(radio('Quay')).toBeChecked();
    expect(radio('Ana · 5 left')).toBeChecked();
  });

  it('saves a comment with the use, trimmed', async () => {
    const user = userEvent.setup();
    await anaBuys(10);
    group.open('/use');
    await user.type(await screen.findByLabelText('Comment (optional)'), '  Belay test day  ');
    await user.click(saveButton());
    expect(await screen.findByRole('heading', { name: 'My passes' })).toBeInTheDocument();
    expect((await group.data()).uses[0].note).toBe('Belay test day');
  });

  it('saves no comment when the box is left empty', async () => {
    const user = userEvent.setup();
    await anaBuys(10);
    group.open('/use');
    await screen.findByLabelText('Comment (optional)');
    await user.click(saveButton());
    await screen.findByRole('heading', { name: 'My passes' });
    expect((await group.data()).uses[0].note).toBeNull();
  });

  it('fills the comment from a suggestion, which can then be edited', async () => {
    const user = userEvent.setup();
    await anaBuys(10);
    group.open('/use');
    const box = await screen.findByLabelText('Comment (optional)');
    await user.click(screen.getByRole('button', { name: 'Sold' }));
    expect(box).toHaveValue('Sold');
    await user.type(box, ' to Jo');
    await user.click(saveButton());
    await screen.findByRole('heading', { name: 'My passes' });
    expect((await group.data()).uses[0].note).toBe('Sold to Jo');
  });

  it('limits the comment length', async () => {
    await anaBuys(10);
    group.open('/use');
    expect(await screen.findByLabelText('Comment (optional)')).toHaveAttribute('maxlength', '200');
  });

  it('logs a pass used by someone outside the group, with no debt', async () => {
    const user = userEvent.setup();
    await anaBuys(10);
    group.open('/use');
    await user.click(await screen.findByRole('radio', { name: 'Outside the group' }));
    expect(screen.getByRole('status')).toHaveTextContent('1 pass will come off Ana’s balance. Nobody in the group owes anything');
    await user.click(screen.getByRole('button', { name: 'Gifted' }));
    await user.click(saveButton());

    expect(await screen.findByRole('heading', { name: 'My passes' })).toBeInTheDocument();
    const { uses } = await group.data();
    expect(uses[0]).toMatchObject({ owner_id: group.ids['Ana'], used_by_id: null, pass_count: 1, note: 'Gifted' });
    expect(screen.getByText('9')).toBeInTheDocument(); // 9 of 10 left
    expect(screen.queryByText(/^from /)).not.toBeInTheDocument(); // nobody owes Ana
  });

  it('still blocks an outside use for more passes than the owner has', async () => {
    const user = userEvent.setup();
    await anaBuys(1);
    group.open('/use');
    await user.click(await screen.findByRole('radio', { name: 'Outside the group' }));
    await user.click(screen.getByRole('button', { name: 'One more pass' }));
    expect(screen.getByRole('alert')).toHaveTextContent('so 2 passes can’t be logged');
    expect(saveButton()).toHaveAttribute('aria-disabled', 'true');
  });

  it('reopens an outside use with its comment for editing', async () => {
    const user = userEvent.setup();
    await anaBuys(5);
    const use = await group.api.saveUse(group.token, {
      gym_id: group.ids['Boulder Hall'],
      outlet_id: null,
      owner_id: group.ids['Ana'],
      used_by_id: null,
      used_on: today,
      pass_count: 1,
      note: 'Sold',
    });
    group.open(`/use/${use.id}`);
    expect(await screen.findByRole('radio', { name: 'Outside the group' })).toBeChecked();
    const box = screen.getByLabelText('Comment (optional)');
    expect(box).toHaveValue('Sold');

    await user.clear(box);
    await user.click(radio('Ben'));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByRole('heading', { name: 'History' });
    expect((await group.data()).uses[0]).toMatchObject({ used_by_id: group.ids['Ben'], note: null });
  });

  it('shows the comment and the outside climber in History, and filters to commented uses', async () => {
    const user = userEvent.setup();
    await anaBuys(5);
    const common = { gym_id: group.ids['Boulder Hall'], outlet_id: null, owner_id: group.ids['Ana'], used_on: today, pass_count: 1 };
    await group.api.saveUse(group.token, { ...common, used_by_id: null, note: 'Sold to Jo' });
    await group.api.saveUse(group.token, { ...common, used_by_id: group.ids['Ben'] });
    group.open('/history');

    expect(await screen.findByText('“Sold to Jo”')).toBeInTheDocument();
    expect(screen.getByText(/Ana's pass, used by someone outside the group/)).toBeInTheDocument();
    expect(screen.getByText(/Ana's pass, used by Ben/)).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Type'), 'Uses with a comment');
    expect(screen.getByText('“Sold to Jo”')).toBeInTheDocument();
    expect(screen.queryByText(/used by Ben/)).not.toBeInTheDocument();
    expect(screen.queryByText('PURCHASE')).not.toBeInTheDocument();
  });

  it('edits an existing use without counting it twice, and can delete it', async () => {
    const user = userEvent.setup();
    await anaBuys(2);
    const use = await group.api.saveUse(group.token, {
      gym_id: group.ids['Boulder Hall'],
      outlet_id: null,
      owner_id: group.ids['Ana'],
      used_by_id: group.ids['Ben'],
      used_on: today,
      pass_count: 2,
    });
    group.open(`/use/${use.id}`);
    expect(await screen.findByRole('heading', { name: 'Edit use' })).toBeInTheDocument();
    // Both passes are still "available" to this use while editing it.
    expect(radio('Ana · 2 left')).toBeChecked();
    expect(screen.getByRole('status')).toHaveTextContent('Ben will owe Ana S$34.90 for these 2 passes.');

    await user.click(screen.getByRole('button', { name: 'Delete this use' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Delete this use?' });
    await user.click(dialog.querySelector('button.btn-danger')!);
    await waitFor(async () => expect((await group.data()).uses).toHaveLength(0));
    expect(await screen.findByRole('heading', { name: 'History' })).toBeInTheDocument();
  });

  describe('a pass from outside the group', () => {
    const visit = (climber: string, over: Record<string, unknown> = {}) =>
      group.api.saveUse(group.token, {
        gym_id: group.ids['Boulder Hall'],
        outlet_id: null,
        owner_id: null,
        used_by_id: group.ids[climber],
        used_on: today,
        pass_count: 1,
        ...over,
      });

    it('records the visit without taking a pass or making anyone owe', async () => {
      const user = userEvent.setup();
      await anaBuys(10);
      group.open('/use');
      await user.click(await screen.findByRole('radio', { name: 'Outside the group pass' }));

      expect(radio('Outside the group pass')).toBeChecked();
      expect(radio('Outside the group pass')).toHaveTextContent('Outside the group');
      expect(screen.getByRole('status')).toHaveTextContent(
        'This records Ana’s visit to Boulder Hall. No pass comes off anyone’s balance and nobody owes anything.',
      );
      expect(screen.getByText(/For a visit on a day pass, a membership or any pass the group does not track\./)).toBeInTheDocument();
      // One visit: there is no number of passes to choose, and the climber has to be a member.
      expect(screen.queryByRole('group', { name: 'Passes' })).not.toBeInTheDocument();
      expect(screen.queryByRole('radio', { name: 'Outside the group' })).not.toBeInTheDocument();
      expect(screen.getByLabelText('Date')).toHaveValue(today);

      await user.click(radio('Ben'));
      expect(screen.getByRole('status')).toHaveTextContent('This records Ben’s visit to Boulder Hall.');
      await user.click(saveButton());

      expect(await screen.findByRole('heading', { name: 'My passes' })).toBeInTheDocument();
      const { uses } = await group.data();
      expect(uses).toHaveLength(1);
      expect(uses[0]).toMatchObject({ owner_id: null, used_by_id: group.ids['Ben'], pass_count: 1, used_on: today });
      expect(screen.getByText('10')).toBeInTheDocument(); // still 10 of 10 left
      expect(screen.queryByText(/^from /)).not.toBeInTheDocument(); // nobody owes Ana
    });

    it('can be logged at a gym where nobody has passes', async () => {
      const user = userEvent.setup();
      group.open('/use');
      expect(await screen.findByText('Nobody has Boulder Hall passes right now.')).toBeInTheDocument();
      await user.click(radio('Outside the group pass'));
      expect(screen.getByRole('status')).toHaveTextContent('This records Ana’s visit to Boulder Hall.');
      await user.click(saveButton());
      expect(await screen.findByRole('heading', { name: 'My passes' })).toBeInTheDocument();
      expect((await group.data()).uses[0]).toMatchObject({ owner_id: null, used_by_id: group.ids['Ana'] });
    });

    it('is not offered while the climber is outside the group, and comes back with a member', async () => {
      const user = userEvent.setup();
      await anaBuys(10);
      group.open('/use');
      await user.click(await screen.findByRole('radio', { name: 'Outside the group' }));
      expect(screen.queryByRole('radio', { name: 'Outside the group pass' })).not.toBeInTheDocument();
      await user.click(radio('Ben'));
      expect(radio('Outside the group pass')).not.toBeChecked();
    });

    it('ignores a link that asks for an outside pass and an outside climber together', async () => {
      await anaBuys(10);
      group.open('/use?owner=outside&climber=outside');
      expect(await screen.findByRole('radio', { name: 'Outside the group' })).toBeChecked();
      expect(screen.queryByRole('radio', { name: 'Outside the group pass' })).not.toBeInTheDocument();
      expect(radio('Ana · 10 left')).toBeChecked();
    });

    it('opens for editing as an outside pass and can be switched to a group pass', async () => {
      const user = userEvent.setup();
      await anaBuys(10);
      const saved = await visit('Ben');
      group.open(`/use/${saved.id}`);
      expect(await screen.findByRole('heading', { name: 'Edit use' })).toBeInTheDocument();
      expect(radio('Outside the group pass')).toBeChecked();
      expect(radio('Ben')).toBeChecked();
      expect(screen.queryByRole('group', { name: 'Passes' })).not.toBeInTheDocument();

      await user.click(radio('Ana · 10 left'));
      expect(screen.getByRole('group', { name: 'Passes' })).toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('Ben will owe Ana');
      await user.click(screen.getByRole('button', { name: 'Save changes' }));
      expect(await screen.findByRole('heading', { name: 'History' })).toBeInTheDocument();
      expect((await group.data()).uses[0]).toMatchObject({ id: saved.id, owner_id: group.ids['Ana'], used_by_id: group.ids['Ben'], pass_count: 1 });
    });

    it('reads in History as a visit, not as passes taken', async () => {
      await anaBuys(10);
      await visit('Ben', { note: 'Day pass' });
      group.open('/history');
      expect(await screen.findByText(/Ben on a pass from outside the group/)).toBeInTheDocument();
      expect(screen.getByText('Visit')).toBeInTheDocument();
      expect(screen.queryByText('−1')).not.toBeInTheDocument();
      expect(screen.queryByText(/more than were available/)).not.toBeInTheDocument();
    });
  });

  it('does not recompute previewUse while typing into the Comment field', async () => {
    const user = userEvent.setup();
    await anaBuys(10);
    const spy = vi.spyOn(ledgerModule, 'previewUse');
    group.open('/use');
    await screen.findByRole('heading', { name: 'Log a use' });
    const callsBefore = spy.mock.calls.length;
    expect(callsBefore).toBeGreaterThan(0);

    await user.type(screen.getByLabelText('Comment (optional)'), 'Sold to friend');
    expect(spy.mock.calls.length).toBe(callsBefore);
  });
});

