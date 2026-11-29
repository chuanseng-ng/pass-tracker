// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addDays } from '../core/ledger';
import { todayISO } from '../lib/dates';
import { makeGroup, type TestGroup } from '../test/harness';

const today = todayISO();
let group: TestGroup;

const radio = (name: string) => screen.getByRole('radio', { name });
const save = () => screen.getByRole('button', { name: 'Save purchase' });
const ready = () => screen.findByRole('heading', { name: 'Add purchase' });

beforeEach(async () => {
  group = await makeGroup();
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe('Add purchase', () => {
  it('starts with the viewer as payer, today as the date, and the gym default expiry', async () => {
    group.open('/purchase');
    await ready();
    expect(radio('Boulder Hall')).toBeChecked();
    expect(radio('Ana')).toBeChecked();
    expect(screen.getByLabelText('Bought on')).toHaveValue(today);
    expect(screen.getByLabelText('Expires on')).toHaveValue(addDays(today, 90));
    expect(screen.getByText(/Expiry is pre-filled from Boulder Hall's default of 90 days/)).toBeInTheDocument();
  });

  it('requires a whole number of passes and saves nothing until it is given', async () => {
    const user = userEvent.setup();
    group.open('/purchase');
    await ready();
    await user.click(save());
    expect(screen.getByRole('alert')).toHaveTextContent('Enter how many passes, as a whole number of 1 or more.');
    expect(screen.getByLabelText('Number of passes')).toBeInvalid();

    for (const bad of ['0', '2.5', 'ten']) {
      await user.clear(screen.getByLabelText('Number of passes'));
      await user.type(screen.getByLabelText('Number of passes'), bad);
      await user.click(save());
      expect(screen.getByRole('alert')).toHaveTextContent('Enter how many passes');
    }
    expect((await group.data()).purchases).toHaveLength(0);
  });

  it('rejects an amount that is not money', async () => {
    const user = userEvent.setup();
    group.open('/purchase');
    await ready();
    await user.type(screen.getByLabelText('Number of passes'), '10');
    await user.type(screen.getByLabelText('Total paid (S$)'), '12.345');
    await user.click(save());
    expect(screen.getByRole('alert')).toHaveTextContent('Enter the amount like 200 or 174.50, or leave it blank.');
    expect((await group.data()).purchases).toHaveLength(0);
  });

  it('shows the per-pass price as the amounts are typed', async () => {
    const user = userEvent.setup();
    group.open('/purchase');
    await ready();
    expect(screen.getByRole('status')).toHaveTextContent('No price entered.');
    await user.type(screen.getByLabelText('Number of passes'), '10');
    await user.type(screen.getByLabelText('Total paid (S$)'), '200');
    expect(screen.getByRole('status')).toHaveTextContent('S$20.00 per pass. This is what others repay when they use one.');
    await user.clear(screen.getByLabelText('Number of passes'));
    await user.type(screen.getByLabelText('Number of passes'), '3');
    expect(screen.getByRole('status')).toHaveTextContent('S$66.67 per pass.');
  });

  it('saves the purchase in cents with the chosen gym, outlet and payer', async () => {
    const user = userEvent.setup();
    group.open('/purchase');
    await ready();
    await user.click(radio('West'));
    await user.click(radio('Ben'));
    await user.type(screen.getByLabelText('Number of passes'), '10');
    await user.type(screen.getByLabelText('Total paid (S$)'), '174.50');
    await user.click(save());

    expect(await screen.findByRole('heading', { name: 'My passes' })).toBeInTheDocument();
    const { purchases } = await group.data();
    expect(purchases).toHaveLength(1);
    expect(purchases[0]).toMatchObject({
      gym_id: group.ids['Boulder Hall'],
      outlet_id: group.ids['West'],
      owner_id: group.ids['Ben'],
      purchased_on: today,
      pass_count: 10,
      total_price_cents: 17450,
      expires_on: addDays(today, 90),
    });
  });

  it('allows price and expiry to be left blank', async () => {
    const user = userEvent.setup();
    group.open('/purchase');
    await ready();
    await user.click(radio('Cliff Lab'));
    expect(screen.getByLabelText('Expires on')).toHaveValue('');
    expect(screen.getByText(/Cliff Lab has no default validity set/)).toBeInTheDocument();
    await user.type(screen.getByLabelText('Number of passes'), '5');
    await user.click(save());

    await screen.findByRole('heading', { name: 'My passes' });
    expect((await group.data()).purchases[0]).toMatchObject({
      gym_id: group.ids['Cliff Lab'],
      outlet_id: group.ids['Quay'], // the gym's only outlet is chosen automatically
      total_price_cents: null,
      expires_on: null,
    });
  });

  it('keeps the expiry following the purchase date until it is edited by hand', async () => {
    group.open('/purchase');
    await ready();
    const boughtOn = screen.getByLabelText('Bought on');
    const expiresOn = screen.getByLabelText('Expires on');
    fireEvent.change(boughtOn, { target: { value: '2030-01-01' } });
    expect(expiresOn).toHaveValue('2030-04-01');
    fireEvent.change(expiresOn, { target: { value: '2030-06-30' } });
    fireEvent.change(boughtOn, { target: { value: '2030-01-15' } });
    expect(expiresOn).toHaveValue('2030-06-30');
  });

  it('rejects an expiry before the purchase date', async () => {
    const user = userEvent.setup();
    group.open('/purchase');
    await ready();
    await user.type(screen.getByLabelText('Number of passes'), '4');
    fireEvent.change(screen.getByLabelText('Expires on'), { target: { value: addDays(today, -1) } });
    await user.click(save());
    expect(screen.getByRole('alert')).toHaveTextContent('Expiry can’t be before the date bought.');
    expect((await group.data()).purchases).toHaveLength(0);
  });

  it('returns to the use form with the buyer selected when opened from "New purchase"', async () => {
    const user = userEvent.setup();
    group.open(`/purchase?return=use&gym=${group.ids['Cliff Lab']}&climber=${group.ids['Ana']}&count=1&date=${today}`);
    await ready();
    expect(radio('Cliff Lab')).toBeChecked();
    await user.click(radio('Cho'));
    await user.type(screen.getByLabelText('Number of passes'), '4');
    await user.type(screen.getByLabelText('Total paid (S$)'), '100');
    await user.click(save());

    expect(await screen.findByRole('heading', { name: 'Log a use' })).toBeInTheDocument();
    expect(radio('Cliff Lab')).toBeChecked();
    expect(radio('Cho · 4 left')).toBeChecked();
    expect(radio('Ana')).toBeChecked();
    expect(screen.getByRole('status')).toHaveTextContent('Ana will owe Cho S$25.00 for this pass.');
  });

  describe('moving a priced purchase to a gym with another currency', () => {
    const saveChanges = () => screen.getByRole('button', { name: 'Save changes' });

    /** Cliff Lab is priced in ringgit; Ana has a S$174.50 batch at Boulder Hall. */
    async function pricedAtBoulderHall(price: number | null = 17450) {
      await group.api.saveGym(group.token, { id: group.ids['Cliff Lab'], name: 'Cliff Lab', default_validity_days: null, currency: 'MYR' });
      return group.api.savePurchase(group.token, {
        gym_id: group.ids['Boulder Hall'],
        outlet_id: null,
        owner_id: group.ids['Ana'],
        purchased_on: '2030-01-01',
        pass_count: 10,
        total_price_cents: price,
        expires_on: null,
      });
    }

    it('refuses, says why, and saves nothing', async () => {
      const user = userEvent.setup();
      const purchase = await pricedAtBoulderHall();
      group.open(`/purchase/${purchase.id}`);
      await screen.findByRole('heading', { name: 'Edit purchase' });
      await user.click(radio('Cliff Lab'));

      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent('This purchase has a price in Singapore dollar (SGD)');
      expect(alert).toHaveTextContent('Cliff Lab uses Malaysian ringgit (MYR)');
      expect(alert).toHaveTextContent('Clear the price and save, then enter it again in MYR.');

      await user.click(saveChanges());
      expect(screen.getByRole('heading', { name: 'Edit purchase' })).toBeInTheDocument();
      expect((await group.data()).purchases[0]).toMatchObject({ gym_id: group.ids['Boulder Hall'], total_price_cents: 17450 });
    });

    it('drops the warning when the gym is switched back', async () => {
      const user = userEvent.setup();
      const purchase = await pricedAtBoulderHall();
      group.open(`/purchase/${purchase.id}`);
      await screen.findByRole('heading', { name: 'Edit purchase' });
      await user.click(radio('Cliff Lab'));
      expect(screen.getByRole('alert')).toBeInTheDocument();
      await user.click(radio('Boulder Hall'));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('allows the move once the price is cleared, saving it with no price', async () => {
      const user = userEvent.setup();
      const purchase = await pricedAtBoulderHall();
      group.open(`/purchase/${purchase.id}`);
      await screen.findByRole('heading', { name: 'Edit purchase' });
      await user.click(radio('Cliff Lab'));
      await user.clear(screen.getByLabelText('Total paid (RM)'));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      await user.click(saveChanges());

      expect(await screen.findByRole('heading', { name: 'History' })).toBeInTheDocument();
      expect((await group.data()).purchases[0]).toMatchObject({ gym_id: group.ids['Cliff Lab'], total_price_cents: null });
    });

    it('lets an unpriced purchase move and take a price in the new currency', async () => {
      const user = userEvent.setup();
      const purchase = await pricedAtBoulderHall(null);
      group.open(`/purchase/${purchase.id}`);
      await screen.findByRole('heading', { name: 'Edit purchase' });
      await user.click(radio('Cliff Lab'));
      await user.type(screen.getByLabelText('Total paid (RM)'), '225');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      await user.click(saveChanges());

      expect(await screen.findByRole('heading', { name: 'History' })).toBeInTheDocument();
      expect((await group.data()).purchases[0]).toMatchObject({ gym_id: group.ids['Cliff Lab'], total_price_cents: 22500 });
    });

    it('does not get in the way when both gyms use the same currency', async () => {
      const user = userEvent.setup();
      const purchase = await group.api.savePurchase(group.token, {
        gym_id: group.ids['Boulder Hall'],
        outlet_id: null,
        owner_id: group.ids['Ana'],
        purchased_on: '2030-01-01',
        pass_count: 10,
        total_price_cents: 17450,
        expires_on: null,
      });
      group.open(`/purchase/${purchase.id}`);
      await screen.findByRole('heading', { name: 'Edit purchase' });
      await user.click(radio('Cliff Lab'));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      await user.click(saveChanges());

      expect(await screen.findByRole('heading', { name: 'History' })).toBeInTheDocument();
      expect((await group.data()).purchases[0]).toMatchObject({ gym_id: group.ids['Cliff Lab'], total_price_cents: 17450 });
    });
  });

  it('sets the price on an existing batch without inventing an expiry', async () => {
    const user = userEvent.setup();
    const purchase = await group.api.savePurchase(group.token, {
      gym_id: group.ids['Boulder Hall'],
      outlet_id: null,
      owner_id: group.ids['Ana'],
      purchased_on: '2030-01-01',
      pass_count: 10,
      total_price_cents: null,
      expires_on: null,
    });
    group.open(`/purchase/${purchase.id}?return=settle`);
    expect(await screen.findByRole('heading', { name: 'Edit purchase' })).toBeInTheDocument();
    expect(screen.getByLabelText('Expires on')).toHaveValue('');
    await user.type(screen.getByLabelText('Total paid (S$)'), '150');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByRole('heading', { name: 'Settle up' })).toBeInTheDocument();
    expect((await group.data()).purchases[0]).toMatchObject({ id: purchase.id, total_price_cents: 15000, expires_on: null });
  });
});
