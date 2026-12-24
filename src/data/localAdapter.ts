import { gymCurrencyLocked, mainCurrencyLocked, type AttendanceStatus, type GroupData, type Session } from '../core/ledger';
import { DEFAULT_CURRENCY, isCurrencyCode } from '../lib/currencies';
import { isISODate } from '../lib/dates';
import { isGymColorKey } from '../lib/gymColors';
import { DEFAULT_TIME_ZONE, isClockTime, isTimeZone } from '../lib/timezones';
import { MAX_NOTE_LENGTH, MAX_PLACE_NAME_LENGTH, type DataApi } from './api';

const ANSWERS: readonly AttendanceStatus[] = ['going', 'interested', 'declined'];

/**
 * DEVELOPMENT AND TESTS ONLY.
 *
 * Keeps groups in memory, or in the given storage (the browser's
 * localStorage in `npm run dev` when no Supabase project is configured).
 * Data never leaves the device, so a share link only works in the browser
 * that created the group. It mirrors the rules the database enforces closely
 * enough to exercise the UI; the SQL functions remain the real thing.
 */

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const STORE_KEY = 'pass-tracker:local-db';

interface Db {
  groups: Record<string, GroupData>;
  /** Calendar feed keys by member id. Kept apart from the group's data, which never includes them. */
  feedKeys?: Record<string, string>;
}

function uuid(): string {
  return globalThis.crypto.randomUUID();
}

/** 64 hex characters, like the database's. */
function newFeedKey(): string {
  return (uuid() + uuid()).replace(/-/g, '');
}

export function createLocalAdapter(storage?: KeyValueStore): DataApi {
  let memory: Db = { groups: {} };
  let lastStamp = 0;

  const load = (): Db => {
    if (!storage) return memory;
    const raw = storage.getItem(STORE_KEY);
    return raw ? (JSON.parse(raw) as Db) : { groups: {} };
  };
  const save = (db: Db) => {
    if (storage) storage.setItem(STORE_KEY, JSON.stringify(db));
    else memory = db;
  };
  /** Strictly increasing timestamps, so "created order" is always defined. */
  const now = (): string => {
    lastStamp = Math.max(Date.now(), lastStamp + 1);
    return new Date(lastStamp).toISOString();
  };

  /** Run `fn` against one group's data and persist whatever it changed. */
  function withGroup<T>(token: string, fn: (data: GroupData) => T): T {
    const db = load();
    const data = db.groups[token];
    if (!data) throw new Error('Unknown group link');
    // A group stored by an earlier version of the app has no sessions yet.
    data.sessions ??= [];
    data.session_attendees ??= [];
    data.group.time_zone ??= DEFAULT_TIME_ZONE;
    const result = fn(data);
    save(db);
    return structuredClone(result);
  }

  function requireName(name: string, what: string): string {
    const trimmed = name.trim();
    if (!trimmed) throw new Error(`${what} name is required`);
    return trimmed;
  }
  function requireUnique(rows: { id: string; name: string }[], name: string, id: string | undefined, what: string) {
    if (rows.some((r) => r.id !== id && r.name.toLowerCase() === name.toLowerCase())) {
      throw new Error(`There is already a ${what} called ${name}`);
    }
  }
  function find<T extends { id: string }>(rows: T[], id: string, what: string): T {
    const row = rows.find((r) => r.id === id);
    if (!row) throw new Error(`${what} not found`);
    return row;
  }
  function removeFrom<T extends { id: string }>(rows: T[], id: string, what: string) {
    const index = rows.findIndex((r) => r.id === id);
    if (index < 0) throw new Error(`${what} not found`);
    rows.splice(index, 1);
  }
  function checkEntry(data: GroupData, e: { gym_id: string; outlet_id: string | null; pass_count: number }, memberIds: string[]) {
    find(data.gyms, e.gym_id, 'Gym');
    if (e.outlet_id !== null && find(data.outlets, e.outlet_id, 'Outlet').gym_id !== e.gym_id) {
      throw new Error('Outlet belongs to a different gym');
    }
    for (const id of memberIds) find(data.members, id, 'Member');
    if (!Number.isInteger(e.pass_count) || e.pass_count <= 0) throw new Error('Pass count must be at least 1');
  }

  /** Same rule as the database: trimmed, upper-cased, three letters; blank means none. */
  function currencyCode(value: string | null | undefined): string | null {
    const code = value?.trim().toUpperCase() || null;
    if (code !== null && !isCurrencyCode(code)) throw new Error('Currency must be a three-letter code like SGD');
    return code;
  }

  /** Same rule as the database: trimmed, blank means none, anything else must be a known IANA zone. */
  function timeZoneName(value: string | null | undefined): string | null {
    const name = value?.trim() || null;
    if (name !== null && !isTimeZone(name)) throw new Error('Unknown time zone: use a name like Asia/Singapore');
    return name;
  }

  /** "19:00" (or the "19:00:00" a database would send) as "19:00"; null stays null. */
  function clockTime(value: string | null, what: string): string | null {
    if (value === null || value === '') return null;
    if (!isClockTime(value)) throw new Error(`${what} time must look like 19:00`);
    return value.slice(0, 5);
  }

  return {
    async createGroup(name, memberNames, currency, timeZone) {
      const db = load();
      const id = uuid();
      const token = (uuid() + uuid()).replace(/-/g, '');
      const group = {
        id,
        name: requireName(name, 'Group'),
        share_token: token,
        currency: currencyCode(currency) ?? DEFAULT_CURRENCY,
        // Like the database: a zone this device does not know falls back instead of failing.
        time_zone: isTimeZone(timeZone?.trim()) ? timeZone.trim() : DEFAULT_TIME_ZONE,
      };
      db.groups[token] = {
        group,
        members: memberNames
          .map((n) => n.trim())
          .filter(Boolean)
          .map((n) => ({ id: uuid(), group_id: id, name: n, active: true, user_id: null })),
        gyms: [],
        outlets: [],
        purchases: [],
        uses: [],
        repayments: [],
        sessions: [],
        session_attendees: [],
      };
      save(db);
      return structuredClone(group);
    },

    async setGroupTimeZone(token, timeZone) {
      return withGroup(token, (data) => {
        const name = timeZoneName(timeZone);
        if (name === null) throw new Error('Unknown time zone: use a name like Asia/Singapore');
        data.group.time_zone = name;
        return data.group;
      });
    },

    async getGroupData(token) {
      return withGroup(token, (data) => data);
    },

    async setGroupCurrency(token, currency) {
      return withGroup(token, (data) => {
        const code = currencyCode(currency);
        if (code === null) throw new Error('Currency must be a three-letter code like SGD');
        // Same guard as the database: relabelling would change what people owe.
        if (code !== data.group.currency && mainCurrencyLocked(data)) {
          throw new Error('Group currency is locked: purchases or repayments are already recorded in it');
        }
        data.group.currency = code;
        // A repayment in the main currency is always stored as "none".
        for (const r of data.repayments) if (r.currency === code) r.currency = null;
        return data.group;
      });
    },

    async saveMember(token, input) {
      return withGroup(token, (data) => {
        const name = requireName(input.name, 'Member');
        requireUnique(data.members, name, input.id, 'member');
        if (input.id) {
          const row = find(data.members, input.id, 'Member');
          row.name = name;
          row.active = input.active ?? row.active;
          return row;
        }
        const row = { id: uuid(), group_id: data.group.id, name, active: input.active ?? true, user_id: null };
        data.members.push(row);
        return row;
      });
    },
    async deleteMember(token, id) {
      withGroup(token, (data) => {
        const used =
          data.purchases.some((p) => p.owner_id === id) ||
          data.uses.some((u) => u.owner_id === id || u.used_by_id === id) ||
          data.repayments.some((r) => r.from_member_id === id || r.to_member_id === id);
        if (used) throw new Error('This member has entries and cannot be deleted');
        removeFrom(data.members, id, 'Member');
        // Like the database: their answers go, and sessions they planned stay with no creator.
        data.session_attendees = data.session_attendees.filter((a) => a.member_id !== id);
        for (const s of data.sessions) if (s.created_by === id) s.created_by = null;
      });
    },

    async saveGym(token, input) {
      return withGroup(token, (data) => {
        const name = requireName(input.name, 'Gym');
        requireUnique(data.gyms, name, input.id, 'gym');
        const days = input.default_validity_days;
        if (days !== null && (!Number.isInteger(days) || days <= 0)) throw new Error('Validity must be a whole number of days');
        // Same rules as the database: blank or missing means automatic, anything else must be a palette key.
        const color = input.color?.trim() || null;
        if (color !== null && !isGymColorKey(color)) throw new Error('Unknown gym colour');
        // Left out = keep (or none for a new gym); null or blank = the group's main currency.
        const currency = currencyCode(input.currency);
        // Left out = keep (or none for a new gym); null or blank = the group's time zone.
        const timeZone = timeZoneName(input.time_zone);
        if (input.id) {
          const row = find(data.gyms, input.id, 'Gym');
          if (input.currency !== undefined && currency !== (row.currency ?? null)) {
            // Same guard as the database: relabelling would change what people owe.
            if (gymCurrencyLocked(data, row.id)) {
              throw new Error('Gym currency is locked: this gym already has purchases with a price');
            }
            row.currency = currency;
          }
          if (input.time_zone !== undefined) row.time_zone = timeZone;
          row.name = name;
          row.default_validity_days = days;
          row.color = color;
          return row;
        }
        const row = { id: uuid(), group_id: data.group.id, name, default_validity_days: days, color, currency, time_zone: timeZone };
        data.gyms.push(row);
        return row;
      });
    },
    async deleteGym(token, id) {
      withGroup(token, (data) => {
        if (data.purchases.some((p) => p.gym_id === id) || data.uses.some((u) => u.gym_id === id)) {
          throw new Error('This gym has entries and cannot be deleted');
        }
        if (data.sessions.some((s) => s.gym_id === id)) throw new Error('This gym has planned sessions and cannot be deleted');
        removeFrom(data.gyms, id, 'Gym');
        data.outlets = data.outlets.filter((o) => o.gym_id !== id);
      });
    },

    async saveOutlet(token, input) {
      return withGroup(token, (data) => {
        const name = requireName(input.name, 'Outlet');
        if (input.id) {
          const row = find(data.outlets, input.id, 'Outlet');
          requireUnique(data.outlets.filter((o) => o.gym_id === row.gym_id), name, row.id, 'outlet');
          row.name = name;
          return row;
        }
        find(data.gyms, input.gym_id, 'Gym');
        requireUnique(data.outlets.filter((o) => o.gym_id === input.gym_id), name, undefined, 'outlet');
        const row = { id: uuid(), gym_id: input.gym_id, name };
        data.outlets.push(row);
        return row;
      });
    },
    async deleteOutlet(token, id) {
      withGroup(token, (data) => {
        if (data.purchases.some((p) => p.outlet_id === id) || data.uses.some((u) => u.outlet_id === id)) {
          throw new Error('This outlet has entries and cannot be deleted');
        }
        removeFrom(data.outlets, id, 'Outlet');
        // Like the database: a session there stays at the gym, with no outlet.
        for (const s of data.sessions) if (s.outlet_id === id) s.outlet_id = null;
      });
    },

    async savePurchase(token, input) {
      return withGroup(token, (data) => {
        checkEntry(data, input, [input.owner_id]);
        if (input.total_price_cents !== null && (!Number.isInteger(input.total_price_cents) || input.total_price_cents < 0)) {
          throw new Error('Price must not be negative');
        }
        if (input.expires_on !== null && input.expires_on < input.purchased_on) {
          throw new Error('Expiry cannot be before the purchase date');
        }
        const { id, ...fields } = input;
        if (id) {
          const stored = find(data.purchases, id, 'Purchase');
          // Same rule as the database: a price is in its gym's currency, so a
          // purchase that keeps a price cannot move to a gym in another one.
          if (stored.total_price_cents !== null && input.total_price_cents !== null && input.gym_id !== stored.gym_id) {
            const currencyOf = (gymId: string) => data.gyms.find((g) => g.id === gymId)?.currency ?? data.group.currency;
            if (currencyOf(input.gym_id) !== currencyOf(stored.gym_id)) {
              throw new Error('Purchase price is in another currency: clear the price before moving it to a gym that uses a different currency');
            }
          }
          return Object.assign(stored, fields);
        }
        const row = { id: uuid(), group_id: data.group.id, ...fields, created_at: now() };
        data.purchases.push(row);
        return row;
      });
    },
    async deletePurchase(token, id) {
      withGroup(token, (data) => removeFrom(data.purchases, id, 'Purchase'));
    },

    // No balance check here, like the database: history may overdraw.
    async saveUse(token, input) {
      return withGroup(token, (data) => {
        // Same rule as the database: a use involves the group through its pass or its climber.
        if (input.owner_id === null && input.used_by_id === null) throw new Error('A use needs a pass owner or a climber in the group');
        checkEntry(data, input, [input.owner_id, input.used_by_id].filter((id): id is string => id !== null));
        // Same rules as the database: trimmed, blank means none, limited length.
        const note = input.note?.trim() || null;
        if (note !== null && note.length > MAX_NOTE_LENGTH) throw new Error(`Comment is longer than ${MAX_NOTE_LENGTH} characters`);
        const { id, session_id: wanted, ...rest } = input;
        // Same rule as the database: a use can only belong to a session at its own gym.
        if (wanted && !data.sessions.some((s) => s.id === wanted && s.gym_id === input.gym_id)) {
          throw new Error('Session not found at this gym');
        }
        const fields = { ...rest, note };
        if (id) {
          const existing = find(data.uses, id, 'Use');
          // Left out = keep, unless the use moves to another gym, which takes it out of its session.
          const session_id = wanted !== undefined ? wanted : existing.gym_id === input.gym_id ? (existing.session_id ?? null) : null;
          return Object.assign(existing, fields, { session_id });
        }
        const row = { id: uuid(), group_id: data.group.id, ...fields, session_id: wanted ?? null, created_at: now() };
        data.uses.push(row);
        return row;
      });
    },
    async deleteUse(token, id) {
      withGroup(token, (data) => removeFrom(data.uses, id, 'Use'));
    },

    async saveRepayment(token, input) {
      return withGroup(token, (data) => {
        find(data.members, input.from_member_id, 'Member');
        find(data.members, input.to_member_id, 'Member');
        if (input.from_member_id === input.to_member_id) throw new Error('A repayment needs two different people');
        if (!Number.isInteger(input.amount_cents) || input.amount_cents <= 0) throw new Error('Amount must be more than zero');
        const { id, currency: wanted, ...fields } = input;
        // Left out = keep (or the main currency for a new one). The main currency is stored as none.
        const code = currencyCode(wanted);
        const currency = code === data.group.currency ? null : code;
        if (id) {
          const existing = find(data.repayments, id, 'Repayment');
          return Object.assign(existing, fields, wanted === undefined ? {} : { currency });
        }
        const row = { id: uuid(), group_id: data.group.id, ...fields, currency, created_at: now() };
        data.repayments.push(row);
        return row;
      });
    },
    async deleteRepayment(token, id) {
      withGroup(token, (data) => removeFrom(data.repayments, id, 'Repayment'));
    },

    // The same rules, in the same order, as save_session in the database.
    async saveSession(token, input) {
      return withGroup(token, (data) => {
        const place = input.place_name?.trim() || null;
        if ((input.gym_id === null) === (place === null)) throw new Error('A session needs a gym or a place name, not both');
        if (place !== null && place.length > MAX_PLACE_NAME_LENGTH) {
          throw new Error(`Place name is longer than ${MAX_PLACE_NAME_LENGTH} characters`);
        }
        if (!isISODate(input.session_date)) throw new Error('A session needs a date');
        const start = clockTime(input.start_time, 'Start');
        const end = clockTime(input.end_time, 'End');
        if (end !== null && start === null) throw new Error('An end time needs a start time');
        if (end !== null && start !== null && end <= start) throw new Error('The end time must be after the start time');
        const note = input.note?.trim() || null;
        if (note !== null && note.length > MAX_NOTE_LENGTH) throw new Error(`Note is longer than ${MAX_NOTE_LENGTH} characters`);
        // A zone is only kept for a one-time place; a gym session uses the gym's.
        const timeZone = place !== null ? timeZoneName(input.time_zone) : null;
        if (input.gym_id !== null) find(data.gyms, input.gym_id, 'Gym');
        if (input.outlet_id !== null) {
          if (input.gym_id === null) throw new Error('A one-time place cannot have an outlet');
          if (find(data.outlets, input.outlet_id, 'Outlet').gym_id !== input.gym_id) throw new Error('Outlet belongs to a different gym');
        }
        const fields = {
          gym_id: input.gym_id,
          outlet_id: input.outlet_id,
          place_name: place,
          time_zone: timeZone,
          session_date: input.session_date,
          start_time: start,
          end_time: end,
          note,
        };
        if (input.id) {
          const existing = find(data.sessions, input.id, 'Session');
          if (existing.gym_id !== input.gym_id && data.uses.some((u) => u.session_id === existing.id)) {
            throw new Error('Session gym is locked: uses are already logged for this session');
          }
          // Who planned it and who answered are not touched by an edit.
          return Object.assign(existing, fields);
        }
        const creator = input.created_by ?? null;
        if (creator !== null) find(data.members, creator, 'Member');
        const going = [...new Set(input.going ?? (creator ? [creator] : []))];
        for (const memberId of going) find(data.members, memberId, 'Member');
        const row: Session = { id: uuid(), group_id: data.group.id, ...fields, created_by: creator, created_at: now() };
        data.sessions.push(row);
        for (const memberId of going) data.session_attendees.push({ session_id: row.id, member_id: memberId, status: 'going' });
        return row;
      });
    },
    async deleteSession(token, id) {
      withGroup(token, (data) => {
        removeFrom(data.sessions, id, 'Session');
        data.session_attendees = data.session_attendees.filter((a) => a.session_id !== id);
        // Uses logged from it stay, unlinked.
        for (const u of data.uses) if (u.session_id === id) u.session_id = null;
      });
    },
    async setAttendance(token, sessionId, memberId, status) {
      withGroup(token, (data) => {
        find(data.sessions, sessionId, 'Session');
        find(data.members, memberId, 'Member');
        if (status !== null && !ANSWERS.includes(status)) throw new Error('An answer must be going, interested or declined');
        const existing = data.session_attendees.find((a) => a.session_id === sessionId && a.member_id === memberId);
        if (status === null) data.session_attendees = data.session_attendees.filter((a) => a !== existing);
        else if (existing) existing.status = status;
        else data.session_attendees.push({ session_id: sessionId, member_id: memberId, status });
      });
    },

    // Feed keys only: nothing here serves a feed, which needs the Worker and the real database.
    async getFeedKey(token, memberId) {
      withGroup(token, (data) => find(data.members, memberId, 'Member'));
      const db = load();
      const keys = (db.feedKeys ??= {});
      keys[memberId] ??= newFeedKey();
      save(db);
      return keys[memberId];
    },
    async resetFeedKey(token, memberId) {
      withGroup(token, (data) => find(data.members, memberId, 'Member'));
      const db = load();
      const keys = (db.feedKeys ??= {});
      keys[memberId] = newFeedKey();
      save(db);
      return keys[memberId];
    },
  };
}
