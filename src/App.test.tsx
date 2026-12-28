// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { createLocalAdapter } from './data/localAdapter';

beforeEach(() => {
  window.localStorage.clear();
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function setupGroup() {
  const api = createLocalAdapter();
  const group = await api.createGroup('Weekend Climbers', ['Ana', 'Ben']);
  const data = await api.getGroupData(group.share_token);
  window.localStorage.setItem(`pass-tracker:viewer:${data.group.id}`, data.members[0].id);
  return { api, token: group.share_token };
}

describe('App shell navigation and header consistency', () => {
  it('scrolls to the top when navigating to a route without a hash', async () => {
    const user = userEvent.setup();
    const { api, token } = await setupGroup();

    render(
      <MemoryRouter initialEntries={[`/g/${token}/settings`]}>
        <App api={api} />
      </MemoryRouter>,
    );

    await screen.findByRole('heading', { name: 'Settings' });
    vi.mocked(window.scrollTo).mockClear();

    await user.click(screen.getByRole('link', { name: 'History' }));
    await screen.findByRole('heading', { name: 'History' });

    expect(window.scrollTo).toHaveBeenCalledWith(0, 0);
  });

  it('does not reset scroll to top when navigating to a hash target', async () => {
    const user = userEvent.setup();
    const { api, token } = await setupGroup();

    render(
      <MemoryRouter initialEntries={[`/g/${token}/plan`]}>
        <App api={api} />
      </MemoryRouter>,
    );

    await screen.findByRole('heading', { name: 'Plan' });
    vi.mocked(window.scrollTo).mockClear();

    await user.click(screen.getByRole('link', { name: 'See your sessions in your own calendar app' }));
    await screen.findByRole('heading', { name: 'Settings' });

    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it('shows the group name eyebrow on every primary tab screen', async () => {
    const user = userEvent.setup();
    const { api, token } = await setupGroup();

    const { container } = render(
      <MemoryRouter initialEntries={[`/g/${token}`]}>
        <App api={api} />
      </MemoryRouter>,
    );

    await screen.findByRole('heading', { name: 'My passes' });
    expect(container.querySelector('.eyebrow')).toHaveTextContent('Weekend Climbers');

    for (const [tabName, heading] of [
      ['Plan', 'Plan'],
      ['History', 'History'],
      ['Settle up', 'Settle up'],
      ['Settings', 'Settings'],
    ] as const) {
      await user.click(screen.getByRole('link', { name: tabName }));
      await screen.findByRole('heading', { name: heading });
      expect(container.querySelector('.eyebrow')).toHaveTextContent('Weekend Climbers');
    }
  });
});
