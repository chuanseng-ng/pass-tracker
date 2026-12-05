// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { friendlyError } from '../components/ui';
import { createLocalAdapter } from '../data/localAdapter';
import { makeGroup, type TestGroup } from '../test/harness';

/**
 * A made-up group whose main currency is SGD, with one gym in Malaysia (MYR)
 * and one in Japan (JPY, no cents). Ana bought passes at all three; Ben used
 * some, so Ben owes Ana S$34.90, RM 45.00 and JP¥3,000, separately.
 */
let group: TestGroup;

async function addTwoCurrencyHistory() {
  const { api, token, ids } = group;
  ids['KL Wall'] = (await api.saveGym(token, { name: 'KL Wall', default_validity_days: null, currency: 'MYR' })).id;
  ids['Tokyo Wall'] = (await api.saveGym(token, { name: 'Tokyo Wall', default_validity_days: null, currency: 'JPY' })).id;
  const buy = (gym: string, pass_count: number, total_price_cents: number) =>
    api.savePurchase(token, { gym_id: ids[gym], outlet_id: null, owner_id: ids.Ana, purchased_on: '2020-01-01', pass_count, total_price_cents, expires_on: null });
  await buy('Boulder Hall', 10, 17450);
  await buy('KL Wall', 10, 22500);
  await buy('Tokyo Wall', 5, 15000);
  const climb = (gym: string, pass_count: number) =>
    api.saveUse(token, { gym_id: ids[gym], outlet_id: null, owner_id: ids.Ana, used_by_id: ids.Ben, used_on: '2020-02-01', pass_count });
  await climb('Boulder Hall', 2);
  await climb('KL Wall', 2);
  await climb('Tokyo Wall', 1);
}

const debtCards = () => screen.getAllByText(/ owes /).map((title) => title.closest('.card') as HTMLElement);
const card = (label: string) => screen.getByText(label).closest('.card') as HTMLElement;

beforeEach(async () => {
  window.localStorage.clear();
  group = await makeGroup();
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe('Home with more than one currency', () => {
  it('shows a single currency exactly as before', async () => {
    group.open('/');
    await screen.findByRole('heading', { name: 'My passes' });
    expect(card('You are owed')).toHaveTextContent('You are owedS$0.00nothing outstanding');
    expect(card('You owe')).toHaveTextContent('You oweS$0.00all settled');
  });

  it('lists one amount per currency for the person who is owed', async () => {
    await addTwoCurrencyHistory();
    group.open('/');
    await screen.findByRole('heading', { name: 'My passes' });
    const owed = card('You are owed');
    expect(within(owed).getByText('S$34.90')).toBeInTheDocument();
    expect(within(owed).getByText('RM 45.00')).toBeInTheDocument();
    expect(within(owed).getByText('JP¥3,000')).toBeInTheDocument();
    expect(owed).toHaveTextContent('from Ben');
    expect(card('You owe')).toHaveTextContent('You oweS$0.00all settled');
  });

  it('and for the person who owes', async () => {
    await addTwoCurrencyHistory();
    group.open('/', 'Ben');
    await screen.findByRole('heading', { name: 'My passes' });
    expect(card('You owe')).toHaveTextContent('You oweS$34.90JP¥3,000RM 45.00to Ana');
    expect(card('You are owed')).toHaveTextContent('You are owedS$0.00nothing outstanding');
  });
});

describe('Settle up with more than one currency', () => {
  beforeEach(addTwoCurrencyHistory);

  it('shows one entry per pair per currency, each explained in its own currency', async () => {
    group.open('/settle');
    await screen.findByRole('heading', { name: 'Settle up' });
    expect(debtCards().map((c) => c.querySelector('.debt-amount')?.textContent)).toEqual(['S$34.90', 'JP¥3,000', 'RM 45.00']);
    for (const c of debtCards()) expect(c).toHaveTextContent('Ben owes Ana');
    expect(screen.getByText('2 Boulder Hall passes at S$17.45')).toBeInTheDocument();
    expect(screen.getByText('2 KL Wall passes at RM 22.50')).toBeInTheDocument();
    expect(screen.getByText('1 Tokyo Wall pass at JP¥3,000')).toBeInTheDocument();
    expect(screen.getByText(/Each currency is kept separate: nothing is converted/)).toBeInTheDocument();
  });

  it('opens the repayment form in that debt’s currency, and a repayment in MYR only reduces the MYR debt', async () => {
    const user = userEvent.setup();
    group.open('/settle');
    await user.click(await screen.findByRole('link', { name: 'Record repayment in MYR' }));
    await screen.findByRole('heading', { name: 'Record repayment' });
    const currencies = screen.getByRole('radiogroup', { name: 'Currency' });
    // Only the currencies the group uses: its main one and each gym's own.
    expect(within(currencies).getAllByRole('radio').map((r) => r.textContent)).toEqual(['SGD', 'MYR', 'JPY']);
    expect(within(currencies).getByRole('radio', { name: 'MYR' })).toBeChecked();
    const amount = screen.getByLabelText('Amount (RM)');
    expect(amount).toHaveValue('45.00');
    expect(screen.getByRole('status')).toHaveTextContent('Ben owes Ana RM 45.00. Paying part of it is fine.');

    await user.clear(amount);
    await user.type(amount, '20');
    await user.click(screen.getByRole('button', { name: 'Save repayment' }));
    await screen.findByRole('heading', { name: 'Settle up' });
    expect(debtCards().map((c) => c.querySelector('.debt-amount')?.textContent)).toEqual(['S$34.90', 'JP¥3,000', 'RM 25.00']);
    expect(screen.getByText('RM 20.00 already repaid')).toBeInTheDocument();
    // The recent repayment shows its own currency.
    expect(screen.getByRole('link', { name: /Ben paid Ana/ })).toHaveTextContent('RM 20.00');
    expect((await group.data()).repayments).toMatchObject([{ amount_cents: 2000, currency: 'MYR' }]);
  });

  it('stores a repayment in the main currency with no currency of its own', async () => {
    const user = userEvent.setup();
    group.open('/settle');
    await user.click(await screen.findByRole('link', { name: 'Record repayment in SGD' }));
    expect(await screen.findByLabelText('Amount (S$)')).toHaveValue('34.90');
    await user.click(screen.getByRole('button', { name: 'Save repayment' }));
    await screen.findByRole('heading', { name: 'Settle up' });
    expect(debtCards().map((c) => c.querySelector('.debt-amount')?.textContent)).toEqual(['JP¥3,000', 'RM 45.00']);
    expect((await group.data()).repayments).toMatchObject([{ amount_cents: 3490, currency: null }]);
  });

  it('switching the currency on the form switches the amount field, what is owed and the warning', async () => {
    const user = userEvent.setup();
    group.open(`/repay?from=${group.ids.Ben}&to=${group.ids.Ana}&amount=4500&currency=MYR`);
    const amount = await screen.findByLabelText('Amount (RM)');
    await user.clear(amount);
    await user.type(amount, '50');
    // The over-repayment warning is worked out within MYR, not against the S$ or JP¥ debts.
    expect(screen.getByRole('alert')).toHaveTextContent('Ben owes Ana RM 45.00. Paying part of it is fine. This is RM 5.00 more');

    await user.click(screen.getByRole('radio', { name: 'JPY' }));
    const yen = screen.getByLabelText('Amount (JP¥)');
    expect(yen).toHaveValue('3000');
    expect(screen.getByRole('status')).toHaveTextContent('Ben owes Ana JP¥3,000.');
    expect(screen.getByText(/It only reduces what is owed in Japanese yen \(JPY\); nothing is converted\./)).toBeInTheDocument();
  });

  it('rejects typed decimals for a currency with no cents', async () => {
    const user = userEvent.setup();
    group.open(`/repay?from=${group.ids.Ben}&to=${group.ids.Ana}&amount=3000&currency=JPY`);
    const yen = await screen.findByLabelText('Amount (JP¥)');
    await user.clear(yen);
    await user.type(yen, '1500.50');
    await user.click(screen.getByRole('button', { name: 'Save repayment' }));
    expect(screen.getByText('Japanese yen has no cents. Enter a whole amount like 3000, with no decimal point.')).toBeInTheDocument();
    expect((await group.data()).repayments).toEqual([]);

    await user.clear(yen);
    await user.type(yen, '1500');
    await user.click(screen.getByRole('button', { name: 'Save repayment' }));
    await screen.findByRole('heading', { name: 'Settle up' });
    expect((await group.data()).repayments).toMatchObject([{ amount_cents: 1500, currency: 'JPY' }]);
    expect(debtCards().map((c) => c.querySelector('.debt-amount')?.textContent)).toEqual(['S$34.90', 'JP¥1,500', 'RM 45.00']);
  });

  it('opens an existing repayment in the currency it was recorded in', async () => {
    const { api, token, ids } = group;
    const saved = await api.saveRepayment(token, { from_member_id: ids.Ben, to_member_id: ids.Ana, amount_cents: 1000, paid_on: '2020-03-01', currency: 'JPY' });
    group.open(`/repay/${saved.id}`);
    expect(await screen.findByLabelText('Amount (JP¥)')).toHaveValue('1000');
    expect(screen.getByRole('radio', { name: 'JPY' })).toBeChecked();
  });
});

describe('a single-currency group’s repayment form', () => {
  it('has no currency choice and keeps its labels', async () => {
    group.open(`/repay?from=${group.ids.Ben}&to=${group.ids.Ana}`);
    expect(await screen.findByLabelText('Amount (S$)')).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'Currency' })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Ben doesn’t owe Ana anything right now.');
  });
});

describe('Add purchase in a gym’s currency', () => {
  beforeEach(addTwoCurrencyHistory);

  it('switches the amount field and per-pass price when the gym is switched', async () => {
    const user = userEvent.setup();
    group.open('/purchase');
    await screen.findByRole('heading', { name: 'Add purchase' });
    await user.click(screen.getByRole('radio', { name: 'Boulder Hall' }));
    expect(screen.getByLabelText('Total paid (S$)')).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'KL Wall' }));
    await user.type(screen.getByLabelText('Number of passes'), '10');
    await user.type(screen.getByLabelText('Total paid (RM)'), '225');
    expect(screen.getByText(/RM 22\.50 per pass\./)).toBeInTheDocument();
    expect(screen.getByText(/KL Wall is priced in Malaysian ringgit \(MYR\), not the group’s SGD\./)).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'Tokyo Wall' }));
    // The same typed digits now mean yen: 225 yen for 10 passes is 22.5 each, shown rounded.
    expect(screen.getByLabelText('Total paid (JP¥)')).toHaveValue('225');
    expect(screen.getByText(/JP¥23 per pass\./)).toBeInTheDocument();
  });

  it('rejects typed decimals for a zero-decimal gym, then saves whole units', async () => {
    const user = userEvent.setup();
    group.open(`/purchase?gym=${group.ids['Tokyo Wall']}`);
    await screen.findByRole('heading', { name: 'Add purchase' });
    await user.type(screen.getByLabelText('Number of passes'), '5');
    const price = screen.getByLabelText('Total paid (JP¥)');
    await user.type(price, '15000.50');
    await user.click(screen.getByRole('button', { name: 'Save purchase' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Japanese yen has no cents. Enter a whole amount like 3000, with no decimal point, or leave it blank.',
    );
    expect((await group.data()).purchases).toHaveLength(3);

    await user.clear(price);
    await user.type(price, '15,000');
    // The message goes as soon as the amount is changed.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText(/JP¥3,000 per pass\./)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save purchase' }));
    await screen.findByRole('heading', { name: 'My passes' });
    const saved = (await group.data()).purchases.at(-1);
    expect(saved).toMatchObject({ gym_id: group.ids['Tokyo Wall'], pass_count: 5, total_price_cents: 15000 });
  });

  it('pre-fills an existing yen purchase without decimals', async () => {
    const yen = (await group.data()).purchases.find((p) => p.gym_id === group.ids['Tokyo Wall'])!;
    group.open(`/purchase/${yen.id}`);
    expect(await screen.findByLabelText('Total paid (JP¥)')).toHaveValue('15000');
  });
});

describe('Log a use at a gym with its own currency', () => {
  beforeEach(addTwoCurrencyHistory);

  it('words the live note in the gym’s currency', async () => {
    const user = userEvent.setup();
    const { ids } = group;
    group.open(`/use?gym=${ids['KL Wall']}&owner=${ids.Ana}&climber=${ids.Ben}`);
    await screen.findByRole('heading', { name: 'Log a use' });
    expect(screen.getByRole('status')).toHaveTextContent('Ben will owe Ana RM 22.50 for this pass.');
    await user.click(screen.getByRole('button', { name: 'One more pass' }));
    expect(screen.getByRole('status')).toHaveTextContent('Ben will owe Ana RM 45.00 for these 2 passes.');

    await user.click(screen.getByRole('radio', { name: 'Tokyo Wall' }));
    expect(screen.getByRole('status')).toHaveTextContent('Ben will owe Ana JP¥6,000 for these 2 passes.');
    await user.click(screen.getByRole('radio', { name: 'Boulder Hall' }));
    expect(screen.getByRole('status')).toHaveTextContent('Ben will owe Ana S$34.90 for these 2 passes.');
  });
});

describe('History with more than one currency', () => {
  it('shows each purchase’s price in its gym’s currency', async () => {
    await addTwoCurrencyHistory();
    group.open('/history');
    await screen.findByRole('heading', { name: 'History' });
    expect(screen.getByText(/paid by Ana · S\$174\.50/)).toBeInTheDocument();
    expect(screen.getByText(/paid by Ana · RM 225\.00/)).toBeInTheDocument();
    expect(screen.getByText(/paid by Ana · JP¥15,000/)).toBeInTheDocument();
  });
});

describe('a gym’s currency', () => {
  const currency = () => screen.getByLabelText('Currency') as HTMLSelectElement;

  it('defaults to the group currency for a new gym, and can be set to its own', async () => {
    const user = userEvent.setup();
    group.open('/settings/gym/new');
    await screen.findByRole('heading', { name: 'Add a gym' });
    expect(currency()).toHaveDisplayValue('Group currency (SGD)');
    expect(currency().options).toHaveLength(20);
    await user.type(screen.getByLabelText('Gym name'), 'Seoul Wall');
    await user.selectOptions(currency(), 'KRW');
    expect(screen.getByText(/Passes bought here are priced in South Korean won \(KRW\)\./)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save gym' }));
    await screen.findByRole('heading', { name: 'Settings' });
    expect((await group.data()).gyms.find((g) => g.name === 'Seoul Wall')?.currency).toBe('KRW');
    // Settings marks a gym that has its own currency.
    expect(screen.getByRole('link', { name: /Seoul Wall/ })).toHaveTextContent('KRW · No default validity');
    expect(screen.getByRole('link', { name: /Cliff Lab/ })).not.toHaveTextContent('SGD');
  });

  it('saves a new gym on the group currency when nothing is chosen', async () => {
    const user = userEvent.setup();
    group.open('/settings/gym/new');
    await user.type(await screen.findByLabelText('Gym name'), 'Granite Co');
    await user.click(screen.getByRole('button', { name: 'Save gym' }));
    await screen.findByRole('heading', { name: 'Settings' });
    expect((await group.data()).gyms.find((g) => g.name === 'Granite Co')?.currency).toBeNull();
  });

  it('can change, and go back to the group currency, while the gym has no priced purchase', async () => {
    const user = userEvent.setup();
    const { api, token, ids } = group;
    await api.savePurchase(token, { gym_id: ids['Cliff Lab'], outlet_id: null, owner_id: ids.Ana, purchased_on: '2020-01-01', pass_count: 5, total_price_cents: null, expires_on: null });
    group.open(`/settings/gym/${ids['Cliff Lab']}`);
    await screen.findByRole('heading', { name: 'Edit gym' });
    expect(currency()).toBeEnabled();
    await user.selectOptions(currency(), 'THB');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByRole('heading', { name: 'Settings' });
    expect((await group.data()).gyms.find((g) => g.name === 'Cliff Lab')?.currency).toBe('THB');

    await user.click(screen.getByRole('link', { name: /Cliff Lab/ }));
    await screen.findByRole('heading', { name: 'Edit gym' });
    expect(currency()).toHaveDisplayValue('THB · Thai baht (฿)');
    await user.selectOptions(currency(), '');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByRole('heading', { name: 'Settings' });
    expect((await group.data()).gyms.find((g) => g.name === 'Cliff Lab')?.currency).toBeNull();
  });

  it('is locked, with an explanation, once the gym has a purchase with a price', async () => {
    const user = userEvent.setup();
    await addTwoCurrencyHistory();
    group.open(`/settings/gym/${group.ids['KL Wall']}`);
    await screen.findByRole('heading', { name: 'Edit gym' });
    expect(currency()).toBeDisabled();
    expect(currency()).toHaveDisplayValue('MYR · Malaysian ringgit (RM)');
    expect(
      screen.getByText(/Locked: this gym already has purchases with a price in Malaysian ringgit \(MYR\), and changing the currency would change what people owe\./),
    ).toBeInTheDocument();
    // Everything else about the gym can still be edited.
    await user.clear(screen.getByLabelText('Gym name'));
    await user.type(screen.getByLabelText('Gym name'), 'KL Climb');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByRole('heading', { name: 'Settings' });
    expect((await group.data()).gyms.find((g) => g.name === 'KL Climb')?.currency).toBe('MYR');
  });
});

describe('the group’s main currency', () => {
  const main = () => screen.getByLabelText('Main currency') as HTMLSelectElement;

  it('can be chosen when a group is created, and defaults to SGD', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/?start']}>
        <App api={group.api} />
      </MemoryRouter>,
    );
    expect(main()).toHaveDisplayValue('SGD · Singapore dollar (S$)');
    expect(main().options).toHaveLength(19);
    await user.type(screen.getByLabelText('Group name'), 'Tokyo Crew');
    await user.type(screen.getByLabelText('Person 1'), 'Emi');
    await user.selectOptions(main(), 'JPY');
    await user.click(screen.getByRole('button', { name: 'Create group' }));
    await screen.findByRole('heading', { name: 'Tokyo Crew is ready' });
    const token = (screen.getByLabelText('Group link') as HTMLInputElement).value.split('/g/')[1];
    expect((await group.api.getGroupData(token)).group.currency).toBe('JPY');
  });

  it('can be changed in Settings while nothing is recorded in it', async () => {
    const user = userEvent.setup();
    group.open('/settings');
    await screen.findByRole('heading', { name: 'Settings' });
    expect(main()).toBeEnabled();
    expect(main()).toHaveDisplayValue('SGD · Singapore dollar (S$)');
    await user.selectOptions(main(), 'MYR');
    await waitFor(async () => expect((await group.data()).group.currency).toBe('MYR'));
    await waitFor(() => expect(main()).toHaveDisplayValue('MYR · Malaysian ringgit (RM)'));
    expect(screen.queryByText('Locked')).not.toBeInTheDocument();
  });

  it('is locked, with an explanation, once a gym that uses it has a priced purchase', async () => {
    await addTwoCurrencyHistory();
    group.open('/settings');
    await screen.findByRole('heading', { name: 'Settings' });
    expect(main()).toBeDisabled();
    expect(screen.getByText('Locked')).toBeInTheDocument();
    expect(
      screen.getByText(/Prices or repayments are already recorded in Singapore dollar \(SGD\), so the group’s main currency can no longer be changed/),
    ).toBeInTheDocument();
  });

  it('stays open when only a gym with its own currency has priced purchases', async () => {
    const { api, token, ids } = group;
    const kl = await api.saveGym(token, { name: 'KL Wall', default_validity_days: null, currency: 'MYR' });
    await api.savePurchase(token, { gym_id: kl.id, outlet_id: null, owner_id: ids.Ana, purchased_on: '2020-01-01', pass_count: 10, total_price_cents: 22500, expires_on: null });
    group.open('/settings');
    await screen.findByRole('heading', { name: 'Settings' });
    expect(main()).toBeEnabled();
  });
});

describe('the guards in the local adapter (mirroring the database)', () => {
  beforeEach(addTwoCurrencyHistory);

  it('refuses to move a priced purchase to a gym in another currency, unless the price is cleared', async () => {
    const { api, token, ids } = group;
    const data = await group.data();
    const mainCurrency = data.group.currency;
    const currencyOf = (gymId: string) => data.gyms.find((g) => g.id === gymId)?.currency ?? mainCurrency;
    const priced = data.purchases.find((p) => p.gym_id === ids['KL Wall'] && p.total_price_cents !== null)!;
    const elsewhere = data.gyms.find((g) => currencyOf(g.id) !== currencyOf(priced.gym_id))!;
    const { id, gym_id, outlet_id, owner_id, purchased_on, pass_count, total_price_cents, expires_on } = priced;
    const same = { id, gym_id, outlet_id, owner_id, purchased_on, pass_count, total_price_cents, expires_on };

    const attempt = api.savePurchase(token, { ...same, gym_id: elsewhere.id, outlet_id: null });
    await expect(attempt).rejects.toThrow('Purchase price is in another currency');
    expect(friendlyError(await attempt.catch((e: unknown) => e))).toMatch(/^This purchase has a price.*Clear the price and save/);
    await expect(api.savePurchase(token, { ...same, gym_id: elsewhere.id, outlet_id: null, total_price_cents: 1 })).rejects.toThrow(/another currency/);
    expect((await group.data()).purchases.find((p) => p.id === id)).toMatchObject({ gym_id, total_price_cents });

    // Staying at the gym, the price can still change.
    await api.savePurchase(token, { ...same, total_price_cents: total_price_cents! + 100 });
    // Moving is fine once the price is cleared, and a price can then be entered there.
    await api.savePurchase(token, { ...same, gym_id: elsewhere.id, outlet_id: null, total_price_cents: null });
    await api.savePurchase(token, { ...same, gym_id: elsewhere.id, outlet_id: null, total_price_cents: 5000 });
    expect((await group.data()).purchases.find((p) => p.id === id)).toMatchObject({ gym_id: elsewhere.id, total_price_cents: 5000 });
  });

  it('refuses to change the currency of a gym with a priced purchase, and says something a person can act on', async () => {
    const { api, token, ids } = group;
    const attempt = api.saveGym(token, { id: ids['KL Wall'], name: 'KL Wall', default_validity_days: null, currency: 'THB' });
    await expect(attempt).rejects.toThrow('Gym currency is locked: this gym already has purchases with a price');
    await expect(api.saveGym(token, { id: ids['KL Wall'], name: 'KL Wall', default_validity_days: null, currency: null })).rejects.toThrow(/locked/);
    expect(friendlyError(await attempt.catch((e: unknown) => e))).toMatch(
      /^This gym already has purchases with a price, so its currency can’t be changed.*add a new gym/,
    );
    expect((await group.data()).gyms.find((g) => g.id === ids['KL Wall'])?.currency).toBe('MYR');
  });

  it('keeps a gym’s currency when a save does not mention it, as an older copy of the app would', async () => {
    const { api, token, ids } = group;
    const saved = await api.saveGym(token, { id: ids['KL Wall'], name: 'KL Climb', default_validity_days: 30 });
    expect(saved).toMatchObject({ name: 'KL Climb', currency: 'MYR', default_validity_days: 30 });
  });

  it('refuses to change the main currency once anything is recorded in it', async () => {
    const { api, token } = group;
    const attempt = api.setGroupCurrency(token, 'MYR');
    await expect(attempt).rejects.toThrow('Group currency is locked: purchases or repayments are already recorded in it');
    expect(friendlyError(await attempt.catch((e: unknown) => e))).toMatch(
      /^This group already has prices or repayments in its main currency, so it can’t be changed.*set the currency on that gym instead/,
    );
    // Setting it to what it already is is not a change.
    await expect(api.setGroupCurrency(token, 'SGD')).resolves.toMatchObject({ currency: 'SGD' });
    expect((await group.data()).group.currency).toBe('SGD');
  });

  it('locks the main currency on a repayment alone, and stores the main currency as none', async () => {
    const api = createLocalAdapter();
    const g = await api.createGroup('Pair', ['Ana', 'Ben'], 'myr');
    expect(g.currency).toBe('MYR');
    const [ana, ben] = (await api.getGroupData(g.share_token)).members;
    await expect(api.setGroupCurrency(g.share_token, 'SGD')).resolves.toMatchObject({ currency: 'SGD' });
    const repayment = await api.saveRepayment(g.share_token, { from_member_id: ben.id, to_member_id: ana.id, amount_cents: 500, paid_on: '2020-01-01', currency: 'SGD' });
    expect(repayment.currency).toBeNull();
    await expect(api.setGroupCurrency(g.share_token, 'MYR')).rejects.toThrow(/Group currency is locked/);
    // Editing it without mentioning a currency keeps it; an explicit one changes it.
    expect((await api.saveRepayment(g.share_token, { id: repayment.id, from_member_id: ben.id, to_member_id: ana.id, amount_cents: 600, paid_on: '2020-01-01' })).currency).toBeNull();
    expect((await api.saveRepayment(g.share_token, { id: repayment.id, from_member_id: ben.id, to_member_id: ana.id, amount_cents: 600, paid_on: '2020-01-01', currency: 'JPY' })).currency).toBe('JPY');
    await expect(api.setGroupCurrency(g.share_token, 'MYR')).resolves.toMatchObject({ currency: 'MYR' });
  });

  it('rejects a currency that is not a three-letter code', async () => {
    const api = createLocalAdapter();
    await expect(api.createGroup('Bad', ['Ana'], 'dollars')).rejects.toThrow('Currency must be a three-letter code like SGD');
    const { token, ids } = group;
    await expect(group.api.saveGym(token, { name: 'Odd Wall', default_validity_days: null, currency: 'S$' })).rejects.toThrow(/three-letter code/);
    await expect(
      group.api.saveRepayment(token, { from_member_id: ids.Ben, to_member_id: ids.Ana, amount_cents: 1, paid_on: '2020-01-01', currency: 'yen!' }),
    ).rejects.toThrow(/three-letter code/);
    expect(friendlyError(new Error('Currency must be a three-letter code like SGD'))).toBe('Choose a currency from the list.');
  });
});
