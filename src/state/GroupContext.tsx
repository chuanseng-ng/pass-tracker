import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { computeLedger, type Gym, type GroupData, type Ledger, type Member, type Outlet } from '../core/ledger';
import type { DataApi } from '../data/api';
import { todayISO } from '../lib/dates';
import { GYM_COLORS, assignGymColors, type GymColor } from '../lib/gymColors';
import { forgetGroup, rememberGroup } from '../lib/recentGroups';

export interface GroupState {
  token: string;
  data: GroupData;
  ledger: Ledger;
  today: string;
  /** The member this device is "viewing as". Identity without login. */
  viewer: Member | null;
  setViewer: (memberId: string) => void;
  api: DataApi;
  /** Run a change against the backend, then reload so everything is recomputed. */
  mutate: <T>(change: (api: DataApi, token: string) => Promise<T>) => Promise<T>;
  memberName: (id: string) => string;
  gymName: (id: string) => string;
  outletName: (id: string | null) => string | null;
  activeMembers: Member[];
  outletsOf: (gymId: string) => Outlet[];
  gym: (id: string) => Gym | undefined;
  /** The colour a gym is shown in: its chosen one, or the automatic one. */
  gymColor: (id: string) => GymColor;
}

const GroupContext = createContext<GroupState | null>(null);

export function useGroup(): GroupState {
  const state = useContext(GroupContext);
  if (!state) throw new Error('useGroup must be used inside a GroupProvider');
  return state;
}

const viewerKey = (groupId: string) => `pass-tracker:viewer:${groupId}`;

function readViewer(groupId: string): string | null {
  try {
    return window.localStorage.getItem(viewerKey(groupId));
  } catch {
    return null;
  }
}

export function GroupProvider({ token, api, children }: { token: string; api: DataApi; children: ReactNode }) {
  const [data, setData] = useState<GroupData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const today = todayISO();

  const reload = useCallback(async () => {
    const fresh = await api.getGroupData(token);
    setData(fresh);
    setViewerId((current) => current ?? readViewer(fresh.group.id));
    // So the installed app, which always starts at "/", can come back here.
    rememberGroup({ token, name: fresh.group.name });
  }, [api, token]);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(null);
    reload().catch((e: unknown) => {
      const message = e instanceof Error ? e.message : String(e);
      // A link that matches no group must not be reopened automatically.
      // Other failures (e.g. no connection) keep the group remembered.
      if (message === 'Unknown group link') forgetGroup(token);
      if (!cancelled) setError(message);
    });
    return () => {
      cancelled = true;
    };
  }, [reload, token]);

  const mutate = useCallback(
    async <T,>(change: (api: DataApi, token: string) => Promise<T>): Promise<T> => {
      const result = await change(api, token);
      await reload();
      return result;
    },
    [api, token, reload],
  );

  const state = useMemo<GroupState | null>(() => {
    if (!data) return null;
    const members = new Map(data.members.map((m) => [m.id, m]));
    const gyms = new Map(data.gyms.map((g) => [g.id, g]));
    const outlets = new Map(data.outlets.map((o) => [o.id, o]));
    const colors = assignGymColors(data.gyms);
    return {
      token,
      data,
      ledger: computeLedger(data, today),
      today,
      viewer: (viewerId && members.get(viewerId)) || null,
      setViewer: (memberId) => {
        setViewerId(memberId);
        try {
          window.localStorage.setItem(viewerKey(data.group.id), memberId);
        } catch {
          // Private browsing: the choice just lasts for this visit.
        }
      },
      api,
      mutate,
      memberName: (id) => members.get(id)?.name ?? 'Someone',
      gymName: (id) => gyms.get(id)?.name ?? 'Unknown gym',
      outletName: (id) => (id ? (outlets.get(id)?.name ?? null) : null),
      activeMembers: data.members.filter((m) => m.active),
      outletsOf: (gymId) => data.outlets.filter((o) => o.gym_id === gymId),
      gym: (id) => gyms.get(id),
      gymColor: (id) => colors.get(id) ?? GYM_COLORS[0],
    };
  }, [data, token, today, viewerId, api, mutate]);

  if (error) {
    return (
      <main className="app">
        <div className="page">
          <h1>Can't open this group</h1>
          <p className="muted">
            {error === 'Unknown group link'
              ? 'This link does not match any group. Check that you copied the whole link.'
              : error}
          </p>
          <a className="btn btn-secondary" href="/?start">
            Go to the start page
          </a>
        </div>
      </main>
    );
  }
  if (!state) {
    return (
      <main className="app">
        <p className="page muted" role="status">
          Loading…
        </p>
      </main>
    );
  }
  return <GroupContext.Provider value={state}>{children}</GroupContext.Provider>;
}
