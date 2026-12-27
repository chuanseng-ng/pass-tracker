// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GYM_COLORS } from '../lib/gymColors';
import { makeGroup, type TestGroup } from '../test/harness';

let group: TestGroup;
const colours = () => screen.getByRole('radiogroup', { name: 'Colour' });
const colour = (name: string) => within(colours()).getByRole('radio', { name });
const gymNamed = async (name: string) => (await group.data()).gyms.find((g) => g.name === name);

beforeEach(async () => {
  // The harness group has two gyms, Boulder Hall and Cliff Lab, both on automatic (blue and orange-red).
  group = await makeGroup();
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe('Gym colour', () => {
  it('offers Automatic and the twelve named colours, with Automatic chosen for a new gym', async () => {
    group.open('/settings/gym/new');
    await screen.findByRole('heading', { name: 'Add a gym' });
    const radios = within(colours()).getAllByRole('radio');
    expect(radios.map((r) => r.getAttribute('aria-label') ?? r.textContent)).toEqual(['Automatic', ...GYM_COLORS.map((c) => c.name)]);
    expect(colour('Automatic')).toBeChecked();
    // Blue and orange-red are taken by the two existing gyms.
    expect(screen.getByText(/Automatic gives this gym a colour no other gym is using: Green at the moment\./)).toBeInTheDocument();
  });

  it('saves a new gym on automatic when no colour is picked', async () => {
    const user = userEvent.setup();
    group.open('/settings/gym/new');
    await user.type(await screen.findByLabelText('Gym name'), 'Granite Co');
    await user.click(screen.getByRole('button', { name: 'Save gym' }));
    await screen.findByRole('heading', { name: 'Settings' });
    expect((await gymNamed('Granite Co'))?.color).toBeNull();
  });

  it('saves a picked colour and shows it chosen when the gym is opened again', async () => {
    const user = userEvent.setup();
    group.open(`/settings/gym/${group.ids['Cliff Lab']}`);
    await screen.findByRole('heading', { name: 'Edit gym' });
    expect(colour('Automatic')).toBeChecked();
    await user.click(colour('Teal'));
    expect(colour('Teal')).toBeChecked();
    expect(colour('Automatic')).not.toBeChecked();
    expect(screen.getByText(/Teal will be used for this gym, for everyone in the group\./)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByRole('heading', { name: 'Settings' });
    expect((await gymNamed('Cliff Lab'))?.color).toBe('teal');

    await user.click(screen.getByRole('link', { name: /Cliff Lab/ }));
    await screen.findByRole('heading', { name: 'Edit gym' });
    expect(colour('Teal')).toBeChecked();
  });

  it('goes back to automatic, and says which colour that is', async () => {
    const user = userEvent.setup();
    await group.api.saveGym(group.token, { id: group.ids['Cliff Lab'], name: 'Cliff Lab', default_validity_days: null, color: 'purple' });
    group.open(`/settings/gym/${group.ids['Cliff Lab']}`);
    await screen.findByRole('heading', { name: 'Edit gym' });
    expect(colour('Purple')).toBeChecked();
    await user.click(colour('Automatic'));
    expect(screen.getByText(/Orange-red at the moment/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(async () => expect((await gymNamed('Cliff Lab'))?.color).toBeNull());
  });

  it('keeps the name and validity when only the colour changes', async () => {
    const user = userEvent.setup();
    group.open(`/settings/gym/${group.ids['Boulder Hall']}`);
    await user.click(within(await screen.findByRole('radiogroup', { name: 'Colour' })).getByRole('radio', { name: 'Lime' }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByRole('heading', { name: 'Settings' });
    expect(await gymNamed('Boulder Hall')).toMatchObject({ name: 'Boulder Hall', default_validity_days: 90, color: 'lime' });
  });
});

describe('local adapter gym colour rules (mirroring the database)', () => {
  const save = (color: string | null | undefined) =>
    group.api.saveGym(group.token, { id: group.ids['Cliff Lab'], name: 'Cliff Lab', default_validity_days: null, color });

  it('stores a palette key and returns it with the group data', async () => {
    expect((await save('red')).color).toBe('red');
    expect((await gymNamed('Cliff Lab'))?.color).toBe('red');
  });

  it('treats blank or missing as automatic', async () => {
    await save('red');
    expect((await save('  ')).color).toBeNull();
    await save('red');
    expect((await save(undefined)).color).toBeNull();
  });

  it('rejects a colour that is not in the palette and keeps the saved one', async () => {
    await save('red');
    await expect(save('chartreuse')).rejects.toThrow('Unknown gym colour');
    await expect(save('Red')).rejects.toThrow('Unknown gym colour');
    expect((await gymNamed('Cliff Lab'))?.color).toBe('red');
  });
});

describe('partial-save recovery', () => {
  it('resyncs form state and retries cleanly when deleting one of two outlets fails', async () => {
    const user = userEvent.setup();
    // Attach a purchase to West so deleting West fails while deleting East succeeds.
    await group.api.savePurchase(group.token, {
      gym_id: group.ids['Boulder Hall'],
      outlet_id: group.ids.West,
      owner_id: group.ids.Ana,
      purchased_on: '2026-11-01',
      pass_count: 10,
      total_price_cents: 15000,
      expires_on: null,
    });

    group.open(`/settings/gym/${group.ids['Boulder Hall']}`);
    const nameInput = await screen.findByLabelText('Gym name');
    await user.clear(nameInput);
    await user.type(nameInput, 'Boulder Hall 2');
    await user.click(screen.getByRole('button', { name: 'Remove outlet East' }));
    await user.click(screen.getByRole('button', { name: 'Remove outlet West' }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('still used by entries in History');
    // East was already deleted; West is restored to visible so the user can retry cleanly.
    expect(screen.queryByDisplayValue('East')).not.toBeInTheDocument();
    expect(screen.getByDisplayValue('West')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByRole('heading', { name: 'Settings' });

    const data = await group.data();
    const updated = data.gyms.find((g) => g.id === group.ids['Boulder Hall']);
    expect(updated?.name).toBe('Boulder Hall 2');
    expect(data.outlets.filter((o) => o.gym_id === updated?.id).map((o) => o.name)).toEqual(['West']);
  });

  it('remembers a newly created gym ID when saving a later outlet fails, so retrying Save succeeds', async () => {
    const user = userEvent.setup();
    const realSaveOutlet = group.api.saveOutlet.bind(group.api);
    let outletCalls = 0;
    group.api.saveOutlet = async (token, input) => {
      outletCalls += 1;
      if (outletCalls === 2) throw new Error('Temporary error');
      return realSaveOutlet(token, input);
    };

    group.open('/settings/gym/new');
    await user.type(await screen.findByLabelText('Gym name'), 'Granite Co');
    await user.type(screen.getByLabelText('New outlet name'), 'North');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await user.type(screen.getByLabelText('New outlet name'), 'South');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await user.click(screen.getByRole('button', { name: 'Save gym' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Temporary error');

    // Retry should update the created gym and save only the remaining outlet.
    await user.click(screen.getByRole('button', { name: /Save/ }));
    await screen.findByRole('heading', { name: 'Settings' });

    const data = await group.data();
    const created = data.gyms.filter((g) => g.name === 'Granite Co');
    expect(created).toHaveLength(1);
    expect(data.outlets.filter((o) => o.gym_id === created[0].id).map((o) => o.name)).toEqual(['North', 'South']);
  });
});

