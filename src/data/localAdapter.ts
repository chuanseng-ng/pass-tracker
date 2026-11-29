import { gymCurrencyLocked, mainCurrencyLocked, type GroupData } from '../core/ledger';
import { DEFAULT_CURRENCY, isCurrencyCode } from '../lib/currencies';
import { isGymColorKey } from '../lib/gymColors';
import { MAX_NOTE_LENGTH, type DataApi } from './api';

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
}

function uuid(): string {
  return globalThis.crypto.randomUUID();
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

  return {
    async createGroup(name, memberNames, currency) {
      const db = load();
      const id = uuid();
      const token = (uuid() + uuid()).replace(/-/g, '');
      const group = { id, name: requireName(name, 'Group'), share_token: token, currency: currencyCode(currency) ?? DEFAULT_CURRENCY };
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
      };
      save(db);
      return structuredClone(group);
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
        if (input.id) {
          const row = find(data.gyms, input.id, 'Gym');
          if (input.currency !== undefined && currency !== (row.currency ?? null)) {
            // Same guard as the database: relabelling would change what people owe.
            if (gymCurrencyLocked(data, row.id)) {
              throw new Error('Gym currency is locked: this gym already has purchases with a price');
            }
            row.currency = currency;
          }
          row.name = name;
          row.default_validity_days = days;
          row.color = color;
          return row;
        }
        const row = { id: uuid(), group_id: data.group.id, name, default_validity_days: days, color, currency };
        data.gyms.push(row);
        return row;
      });
    },
    async deleteGym(token, id) {
      withGroup(token, (data) => {
        if (data.purchases.some((p) => p.gym_id === id) || data.uses.some((u) => u.gym_id === id)) {
          throw new Error('This gym has entries and cannot be deleted');
        }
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
        if (id) return Object.assign(find(data.purchases, id, 'Purchase'), fields);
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
        checkEntry(data, input, input.used_by_id === null ? [input.owner_id] : [input.owner_id, input.used_by_id]);
        // Same rules as the database: trimmed, blank means none, limited length.
        const note = input.note?.trim() || null;
        if (note !== null && note.length > MAX_NOTE_LENGTH) throw new Error(`Comment is longer than ${MAX_NOTE_LENGTH} characters`);
        const { id, ...rest } = input;
        const fields = { ...rest, note };
        if (id) return Object.assign(find(data.uses, id, 'Use'), fields);
        const row = { id: uuid(), group_id: data.group.id, ...fields, created_at: now() };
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
  };
}
