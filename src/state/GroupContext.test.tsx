// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GroupData } from '../core/ledger';
import type { DataApi } from '../data/api';
import { createLocalAdapter } from '../data/localAdapter';
import { readRecentGroups } from '../lib/recentGroups';
import { GroupProvider, useGroup } from './GroupContext';

function GroupProbe({ onState }: { onState?: (state: ReturnType<typeof useGroup>) => void }) {
  const state = useGroup();
  onState?.(state);
  return (
    <div>
      <span data-testid="group-name">{state.data.group.name}</span>
      <span data-testid="today">{state.today}</span>
    </div>
  );
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('GroupProvider lifecycle', () => {
  it('ignores stale responses when the token switches before an earlier load finishes', async () => {
    const adapter = createLocalAdapter();
    const groupA = await adapter.createGroup('Group A', ['Ana']);
    const groupB = await adapter.createGroup('Group B', ['Ben']);
    const dataA = await adapter.getGroupData(groupA.share_token);
    const dataB = await adapter.getGroupData(groupB.share_token);

    let resolveA!: (data: GroupData) => void;
    const pendingA = new Promise<GroupData>((resolve) => {
      resolveA = resolve;
    });

    const api: DataApi = {
      ...adapter,
      getGroupData: vi.fn((token: string) => (token === groupA.share_token ? pendingA : Promise.resolve(dataB))),
    };

    const { rerender } = render(
      <GroupProvider token={groupA.share_token} api={api}>
        <GroupProbe />
      </GroupProvider>,
    );

    rerender(
      <GroupProvider token={groupB.share_token} api={api}>
        <GroupProbe />
      </GroupProvider>,
    );

    expect(await screen.findByTestId('group-name')).toHaveTextContent('Group B');

    await act(async () => {
      resolveA(dataA);
      await pendingA;
    });

    expect(screen.getByTestId('group-name')).toHaveTextContent('Group B');
    expect(readRecentGroups().map((g) => g.token)).toEqual([groupB.share_token]);
  });

  it('ignores an earlier stale response for the same token after an A -> B -> A switch', async () => {
    const adapter = createLocalAdapter();
    const groupA = await adapter.createGroup('Group A (stale)', ['Ana']);
    const groupB = await adapter.createGroup('Group B', ['Ben']);
    const staleA = await adapter.getGroupData(groupA.share_token);
    const freshA: GroupData = {
      ...staleA,
      group: { ...staleA.group, name: 'Group A (fresh)' },
    };
    const dataB = await adapter.getGroupData(groupB.share_token);

    let resolveFirstA!: (data: GroupData) => void;
    const firstA = new Promise<GroupData>((resolve) => {
      resolveFirstA = resolve;
    });

    let callsForA = 0;
    const api: DataApi = {
      ...adapter,
      getGroupData: vi.fn((token: string) => {
        if (token === groupA.share_token) {
          callsForA += 1;
          return callsForA === 1 ? firstA : Promise.resolve(freshA);
        }
        return Promise.resolve(dataB);
      }),
    };

    const { rerender } = render(
      <GroupProvider token={groupA.share_token} api={api}>
        <GroupProbe />
      </GroupProvider>,
    );

    rerender(
      <GroupProvider token={groupB.share_token} api={api}>
        <GroupProbe />
      </GroupProvider>,
    );
    expect(await screen.findByTestId('group-name')).toHaveTextContent('Group B');

    rerender(
      <GroupProvider token={groupA.share_token} api={api}>
        <GroupProbe />
      </GroupProvider>,
    );
    expect(await screen.findByTestId('group-name')).toHaveTextContent('Group A (fresh)');

    await act(async () => {
      resolveFirstA(staleA);
      await firstA;
    });

    expect(screen.getByTestId('group-name')).toHaveTextContent('Group A (fresh)');
    expect(readRecentGroups().find((g) => g.token === groupA.share_token)?.name).toBe('Group A (fresh)');
  });

  it('refreshes today when the tab becomes visible after midnight', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 26, 23, 59, 50));

    const adapter = createLocalAdapter();
    const group = await adapter.createGroup('Night Climbers', ['Ana']);

    render(
      <GroupProvider token={group.share_token} api={adapter}>
        <GroupProbe />
      </GroupProvider>,
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByTestId('today')).toHaveTextContent('2026-12-26');

    vi.setSystemTime(new Date(2026, 11, 27, 0, 0, 10));
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    expect(screen.getByTestId('today')).toHaveTextContent('2026-12-27');
  });

  it('reloads group data on error only when reloadOnError is enabled', async () => {
    const adapter = createLocalAdapter();
    const group = await adapter.createGroup('Climb Crew', ['Ana']);
    const getGroupData = vi.spyOn(adapter, 'getGroupData');

    let latest: ReturnType<typeof useGroup> | null = null;
    render(
      <GroupProvider token={group.share_token} api={adapter}>
        <GroupProbe onState={(state) => (latest = state)} />
      </GroupProvider>,
    );

    await waitFor(() => expect(latest).not.toBeNull());
    expect(getGroupData).toHaveBeenCalledTimes(1);

    await expect(
      act(async () => {
        await latest!.mutate(async () => {
          throw new Error('plain failure');
        });
      }),
    ).rejects.toThrow('plain failure');
    expect(getGroupData).toHaveBeenCalledTimes(1);

    let caught: unknown;
    await act(async () => {
      try {
        await latest!.mutate(
          async (a, t) => {
            await a.saveGym(t, { name: 'Partial Gym', default_validity_days: null });
            throw new Error('second step failed');
          },
          { reloadOnError: true },
        );
      } catch (e) {
        caught = e;
      }
    });

    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toBe('second step failed');
    expect(getGroupData).toHaveBeenCalledTimes(2);
    expect(latest!.data.gyms.map((g) => g.name)).toContain('Partial Gym');
  });
});
