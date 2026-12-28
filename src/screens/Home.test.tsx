// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { createLocalAdapter } from '../data/localAdapter';
import { todayISO } from '../lib/dates';

beforeEach(() => {
  window.localStorage.clear();
});
afterEach(cleanup);

async function setupGroup(opts: { withGym?: boolean; withPurchase?: boolean } = {}) {
  const api = createLocalAdapter();
  const group = await api.createGroup('Boulder Crew', ['Ana', 'Ben']);
  const data = await api.getGroupData(group.share_token);
  const ana = data.members[0];
  let gymId = '';
  if (opts.withGym) {
    const gym = await api.saveGym(group.share_token, { name: 'Boulder Hall', default_validity_days: 365 });
    gymId = gym.id;
    if (opts.withPurchase) {
      await api.savePurchase(group.share_token, {
        gym_id: gym.id,
        outlet_id: null,
        owner_id: ana.id,
        purchased_on: todayISO(),
        pass_count: 10,
        total_price_cents: 18000,
        expires_on: null,
      });
    }
  }
  return { api, token: group.share_token, groupId: data.group.id, anaId: ana.id, gymId };
}

describe('Home screen onboarding and interactive punch cards', () => {
  it('uses device-neutral copy on ViewerPicker', async () => {
    const { api, token } = await setupGroup();
    render(
      <MemoryRouter initialEntries={[`/g/${token}`]}>
        <App api={api} />
      </MemoryRouter>,
    );
    expect(await screen.findByRole('heading', { name: 'Who are you?' })).toBeInTheDocument();
    expect(screen.getByText(/This device will remember it/)).toBeInTheDocument();
  });

  it('promotes Add your first gym as primary CTA when no gyms exist', async () => {
    const { api, token, groupId, anaId } = await setupGroup();
    window.localStorage.setItem(`pass-tracker:viewer:${groupId}`, anaId);

    render(
      <MemoryRouter initialEntries={[`/g/${token}`]}>
        <App api={api} />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: 'My passes' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Pass balances' })).toBeInTheDocument();
    const addGym = screen.getByRole('link', { name: 'Add your first gym' });
    expect(addGym).toHaveClass('btn-primary');
    expect(addGym).toHaveAttribute('href', `/g/${token}/settings/gym/new`);
  });

  it('promotes Add purchase as primary CTA when gyms exist but viewer has no passes', async () => {
    const { api, token, groupId, anaId } = await setupGroup({ withGym: true });
    window.localStorage.setItem(`pass-tracker:viewer:${groupId}`, anaId);

    render(
      <MemoryRouter initialEntries={[`/g/${token}`]}>
        <App api={api} />
      </MemoryRouter>,
    );

    await screen.findByRole('heading', { name: 'My passes' });
    expect(screen.getByRole('link', { name: 'Add purchase' })).toHaveClass('btn-primary');
    expect(screen.getByRole('link', { name: 'Log a use' })).toHaveClass('btn-secondary');
  });

  it('keeps Log a use primary and links each gym Ticket to Log a use for that gym', async () => {
    const { api, token, groupId, anaId, gymId } = await setupGroup({ withGym: true, withPurchase: true });
    window.localStorage.setItem(`pass-tracker:viewer:${groupId}`, anaId);

    render(
      <MemoryRouter initialEntries={[`/g/${token}`]}>
        <App api={api} />
      </MemoryRouter>,
    );

    await screen.findByRole('heading', { name: 'My passes' });
    expect(screen.getByRole('link', { name: 'Log a use' })).toHaveClass('btn-primary');
    expect(screen.getByRole('link', { name: 'Add purchase' })).toHaveClass('btn-secondary');

    const ticketLink = screen.getByRole('link', { name: /Boulder Hall/ });
    expect(ticketLink).toHaveAttribute('href', `/g/${token}/use?gym=${gymId}`);
  });
});
