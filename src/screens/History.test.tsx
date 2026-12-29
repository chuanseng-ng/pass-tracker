// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { todayISO } from '../lib/dates';
import { makeGroup } from '../test/harness';

beforeEach(() => {
  window.localStorage.clear();
});
afterEach(cleanup);

describe('History compact filters and Clear button', () => {
  it('uses compact type labels, shows Clear only when filtered, and resets all filters', async () => {
    const user = userEvent.setup();
    const group = await makeGroup();
    const today = todayISO();

    await group.api.savePurchase(group.token, {
      gym_id: group.ids['Boulder Hall'],
      outlet_id: null,
      owner_id: group.ids.Ana,
      purchased_on: today,
      pass_count: 10,
      total_price_cents: 18000,
      expires_on: null,
    });
    await group.api.saveUse(group.token, {
      gym_id: group.ids['Boulder Hall'],
      outlet_id: null,
      owner_id: group.ids.Ana,
      used_by_id: group.ids.Ben,
      used_on: today,
      pass_count: 1,
      note: 'Guest climb',
    });

    const data = await group.data();
    window.localStorage.setItem(`pass-tracker:viewer:${data.group.id}`, group.ids.Ana);

    render(
      <MemoryRouter initialEntries={[`/g/${group.token}/history`]}>
        <App api={group.api} />
      </MemoryRouter>,
    );

    await screen.findByRole('heading', { name: 'History' });
    const typeSelect = screen.getByLabelText('Type') as HTMLSelectElement;
    expect(Array.from(typeSelect.options).map((o) => o.textContent)).toEqual([
      'All types',
      'Uses',
      'Purchases',
      'With comment',
    ]);
    expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument();

    await user.selectOptions(typeSelect, 'commented');
    expect(screen.getByRole('button', { name: 'Clear' })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Boulder Hall/ })).toHaveLength(1);

    await user.selectOptions(screen.getByLabelText('Person'), group.ids.Ben);
    await user.selectOptions(screen.getByLabelText('Gym'), group.ids['Boulder Hall']);

    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument();
    expect((screen.getByLabelText('Type') as HTMLSelectElement).value).toBe('all');
    expect((screen.getByLabelText('Person') as HTMLSelectElement).value).toBe('');
    expect((screen.getByLabelText('Gym') as HTMLSelectElement).value).toBe('');
    expect(screen.getAllByRole('link', { name: /Boulder Hall/ })).toHaveLength(2);
  });
});
