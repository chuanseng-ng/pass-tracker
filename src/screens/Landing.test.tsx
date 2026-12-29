// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { readRecentGroups, rememberGroup } from '../lib/recentGroups';
import { makeGroup, type TestGroup } from '../test/harness';

let group: TestGroup;

/** Renders the app at a path outside any group, as the installed app does on launch. */
async function openAt(path: string) {
  const data = await group.data();
  window.localStorage.setItem(`pass-tracker:viewer:${data.group.id}`, group.ids.Ana);
  render(
    <MemoryRouter initialEntries={[path]}>
      <App api={group.api} />
    </MemoryRouter>,
  );
}

beforeEach(async () => {
  window.localStorage.clear();
  group = await makeGroup();
});
afterEach(cleanup);

describe('start page with no remembered group', () => {
  it('offers to open a link or start a group, and lists nothing', async () => {
    await openAt('/');
    expect(screen.getByRole('heading', { name: 'Open a group link' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Start a new group' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Your groups on this device' })).not.toBeInTheDocument();
  });

  it('opens a pasted group link', async () => {
    await openAt('/');
    await userEvent.type(screen.getByLabelText('Group link'), `https://passes.example.com/g/${group.token}`);
    await userEvent.click(screen.getByRole('button', { name: 'Open group' }));
    expect(await screen.findByRole('heading', { name: 'My passes' })).toBeInTheDocument();
  });

  it('explains when the pasted text is not a group link', async () => {
    await openAt('/');
    await userEvent.type(screen.getByLabelText('Group link'), 'hello');
    await userEvent.click(screen.getByRole('button', { name: 'Open group' }));
    expect(screen.getByRole('alert')).toHaveTextContent('doesn’t look like a group link');
    expect(screen.queryByRole('heading', { name: 'My passes' })).not.toBeInTheDocument();
  });

  it('uses "Start a group" title, puts group creation before link pasting, adds a placeholder, and avoids duplicate dev banners', async () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <App api={group.api} localOnly />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { level: 1, name: 'Start a group' })).toBeInTheDocument();
    expect(screen.getByLabelText('Group name')).toHaveAttribute('placeholder', 'e.g. Weekend Climbers');

    const startHeading = screen.getByRole('heading', { name: 'Start a new group' });
    const openHeading = screen.getByRole('heading', { name: 'Open a group link' });
    expect(startHeading.compareDocumentPosition(openHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    expect(screen.getAllByText(/Development mode:/i)).toHaveLength(1);
  });
});

describe('remembering the group', () => {
  it('remembers a group once it has been opened', async () => {
    expect(readRecentGroups()).toEqual([]);
    group.open('');
    expect(await screen.findByRole('heading', { name: 'My passes' })).toBeInTheDocument();
    expect(readRecentGroups().map((g) => [g.token, g.name])).toEqual([[group.token, 'Test Climbers']]);
  });

  it('goes straight back to the last group when the app starts at "/"', async () => {
    rememberGroup({ token: group.token, name: 'Test Climbers' });
    await openAt('/');
    expect(await screen.findByRole('heading', { name: 'My passes' })).toBeInTheDocument();
  });

  it('stays on the start page for "/?start" and lists the group', async () => {
    rememberGroup({ token: group.token, name: 'Test Climbers' });
    await openAt('/?start');
    expect(screen.getByRole('heading', { name: 'Your groups on this device' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Test Climbers' }));
    expect(await screen.findByRole('heading', { name: 'My passes' })).toBeInTheDocument();
  });

  it('Remove takes the group off this device without deleting it', async () => {
    rememberGroup({ token: group.token, name: 'Test Climbers' });
    await openAt('/?start');
    await userEvent.click(screen.getByRole('button', { name: 'Remove Test Climbers from this device' }));
    expect(screen.queryByRole('link', { name: 'Test Climbers' })).not.toBeInTheDocument();
    expect(readRecentGroups()).toEqual([]);
    expect((await group.data()).group.name).toBe('Test Climbers');
  });

  it('forgets a remembered link that matches no group, so it is not reopened', async () => {
    const missing = 'f'.repeat(64);
    rememberGroup({ token: missing, name: 'Gone' });
    await openAt('/');
    expect(await screen.findByRole('heading', { name: /open this group/ })).toBeInTheDocument();
    await waitFor(() => expect(readRecentGroups()).toEqual([]));
    expect(screen.getByRole('link', { name: 'Go to the start page' })).toHaveAttribute('href', '/?start');
  });

  it('Settings links to the start page without bouncing back', async () => {
    group.open('/settings');
    const link = await screen.findByRole('link', { name: 'Switch group or start a new one' });
    await userEvent.click(link);
    expect(await screen.findByRole('heading', { name: 'Your groups on this device' })).toBeInTheDocument();
  });
});

describe('creating a group and copying its link', () => {
  async function createNewGroup(user: ReturnType<typeof userEvent.setup>) {
    await openAt('/?start');
    await user.type(screen.getByLabelText('Group name'), 'Friday Crew');
    await user.type(screen.getByLabelText('Person 1'), 'Ana');
    await user.click(screen.getByRole('button', { name: 'Create group' }));
    await screen.findByRole('heading', { name: 'Friday Crew is ready' });
  }

  it('confirms when Copy link succeeds', async () => {
    const user = userEvent.setup();
    await createNewGroup(user);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async () => {} },
    });
    await user.click(screen.getByRole('button', { name: 'Copy link' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Link copied.');
  });

  it('shows a warning when Copy link is blocked', async () => {
    const user = userEvent.setup();
    await createNewGroup(user);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async () => Promise.reject(new Error('denied')) },
    });
    await user.click(screen.getByRole('button', { name: 'Copy link' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t copy automatically');
  });
});

