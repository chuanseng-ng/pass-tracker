import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { computeLedger, type Gym, type GroupData, type Ledger, type Member, type Outlet, type Session } from '../core/ledger';
import type { DataApi } from '../data/api';
import { todayISO } from '../lib/dates';
import { GYM_COLORS, assignGymColors, type GymColor } from '../lib/gymColors';
import { forgetGroup, rememberGroup } from '../lib/recentGroups';
import { defaultStorage } from '../lib/storage';
import { deviceTimeZone, resolveZone } from '../lib/timezones';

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
  mutate: <T>(change: (api: DataApi, token: string) => Promise<T>, options?: { reloadOnError?: boolean }) => Promise<T>;
  memberName: (id: string) => string;
  gymName: (id: string) => string;
  outletName: (id: string | null) => string | null;
  activeMembers: Member[];
  outletsOf: (gymId: string) => Outlet[];
  gym: (id: string) => Gym | undefined;
  /** The colour a gym is shown in: its chosen one, or the automatic one. */
  gymColor: (id: string) => GymColor;
  /** The group's home time zone. */
  groupZone: string;
  /** This device's own time zone: what "for you" means when a session is elsewhere. */
  deviceZone: string;
  /** The zone a session's times are in: a one-time place's own, else its gym's, else the group's. */
  sessionZone: (session: Pick<Session, 'gym_id' | 'time_zone'>) => string;
  /** Where a session is: "Gym · Outlet", or the one-time place's name. */
  sessionPlace: (session: Pick<Session, 'gym_id' | 'outlet_id' | 'place_name'>) => string;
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
    return defaultStorage()?.getItem(viewerKey(groupId)) ?? null;
  } catch {
    return null;
  }
}

export function GroupProvider({ token, api, children }: { token: string; api: DataApi; children: ReactNode }) {
  const [data, setData] = useState<GroupData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [today, setToday] = useState(() => todayISO());
  const activeTokenRef = useRef(token);
  const mountedRef = useRef(true);
  const requestIdRef = useRef(0);

  useEffect(() => {
    activeTokenRef.current = token;
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestIdRef.current += 1;
    };
  }, [token]);

  useEffect(() => {
    const syncToday = () => {
      if (document.visibilityState === 'hidden') return;
      const next = todayISO();
      setToday((prev) => (prev === next ? prev : next));
    };
    document.addEventListener('visibilitychange', syncToday);
    window.addEventListener('focus', syncToday);
    return () => {
      document.removeEventListener('visibilitychange', syncToday);
      window.removeEventListener('focus', syncToday);
    };
  }, []);

  const reload = useCallback(async () => {
    const requestedToken = token;
    const requestId = ++requestIdRef.current;
    const fresh = await api.getGroupData(requestedToken);
    if (!mountedRef.current || activeTokenRef.current !== requestedToken || requestIdRef.current !== requestId) return;
    setData(fresh);
    setViewerId((current) => current ?? readViewer(fresh.group.id));
    // So the installed app, which always starts at "/", can come back here.
    rememberGroup({ token: requestedToken, name: fresh.group.name });
  }, [api, token]);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(null);
    setViewerId(null);
    const expectedRequestId = requestIdRef.current + 1;
    reload().catch((e: unknown) => {
      if (cancelled || !mountedRef.current || activeTokenRef.current !== token || requestIdRef.current !== expectedRequestId) return;
      const message = e instanceof Error ? e.message : String(e);
      // A link that matches no group must not be reopened automatically.
      // Other failures (e.g. no connection) keep the group remembered.
      if (message === 'Unknown group link') forgetGroup(token);
      setError(message);
    });
    return () => {
      cancelled = true;
    };
  }, [reload, token]);

  const mutate = useCallback(
    async <T,>(change: (api: DataApi, token: string) => Promise<T>, options?: { reloadOnError?: boolean }): Promise<T> => {
      try {
        const result = await change(api, token);
        await reload();
        return result;
      } catch (err) {
        if (options?.reloadOnError) await reload().catch(() => {});
        throw err;
      }
    },
    [api, token, reload],
  );

  const state = useMemo<GroupState | null>(() => {
    if (!data) return null;
    const members = new Map(data.members.map((m) => [m.id, m]));
    const gyms = new Map(data.gyms.map((g) => [g.id, g]));
    const outlets = new Map(data.outlets.map((o) => [o.id, o]));
    const colors = assignGymColors(data.gyms);
    const groupZone = resolveZone(data.group.time_zone);
    return {
      token,
      data,
      ledger: computeLedger(data, today),
      today,
      viewer: (viewerId && members.get(viewerId)) || null,
      setViewer: (memberId) => {
        setViewerId(memberId);
        try {
          defaultStorage()?.setItem(viewerKey(data.group.id), memberId);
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
      groupZone,
      deviceZone: deviceTimeZone(),
      sessionZone: (session) =>
        session.gym_id === null ? resolveZone(session.time_zone, groupZone) : resolveZone(gyms.get(session.gym_id)?.time_zone, groupZone),
      sessionPlace: (session) =>
        session.gym_id === null
          ? (session.place_name ?? 'Somewhere else')
          : [gyms.get(session.gym_id)?.name ?? 'Unknown gym', session.outlet_id ? outlets.get(session.outlet_id)?.name : null]
              .filter(Boolean)
              .join(' · '),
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
