import type { Group, GroupData, Gym, ISODate, Member, Outlet, Purchase, Repayment, Use } from '../core/ledger';

/**
 * The one interface the UI (and the import script) uses to reach stored data.
 *
 * Two implementations exist:
 *   - rpcAdapter:   calls the Postgres functions (through Supabase in the app,
 *                   or straight through `pg` in scripts and tests)
 *   - localAdapter: keeps everything in the browser / in memory, for
 *                   development and tests only
 *
 * Every call takes the group's share token; there are no logins yet.
 * Saving with no `id` creates a row; with an `id` it updates that row.
 */
export interface DataApi {
  /** `currency` is the group's main currency; left out, it is SGD. */
  createGroup(name: string, memberNames: string[], currency?: string): Promise<Group>;
  getGroupData(token: string): Promise<GroupData>;
  /**
   * Changes the group's main currency. Refused once anything is recorded in
   * the main currency (a priced purchase at a gym with no currency of its
   * own, or a repayment), because that would relabel what people owe.
   */
  setGroupCurrency(token: string, currency: string): Promise<Group>;

  saveMember(token: string, input: MemberInput): Promise<Member>;
  deleteMember(token: string, id: string): Promise<void>;
  saveGym(token: string, input: GymInput): Promise<Gym>;
  deleteGym(token: string, id: string): Promise<void>;
  saveOutlet(token: string, input: OutletInput): Promise<Outlet>;
  deleteOutlet(token: string, id: string): Promise<void>;

  savePurchase(token: string, input: PurchaseInput): Promise<Purchase>;
  deletePurchase(token: string, id: string): Promise<void>;
  saveUse(token: string, input: UseInput): Promise<Use>;
  deleteUse(token: string, id: string): Promise<void>;
  saveRepayment(token: string, input: RepaymentInput): Promise<Repayment>;
  deleteRepayment(token: string, id: string): Promise<void>;
}

export interface MemberInput {
  id?: string;
  name: string;
  active?: boolean;
}

export interface GymInput {
  id?: string;
  name: string;
  default_validity_days: number | null;
  /** A palette key from src/lib/gymColors.ts; null or left out = automatic. */
  color?: string | null;
  /**
   * A currency code for a gym priced in its own currency, or null for "the
   * group's main currency". Left out: a new gym uses the main currency and an
   * existing gym keeps what it has. Changing it is refused once the gym has a
   * purchase with a price.
   */
  currency?: string | null;
}

export interface OutletInput {
  id?: string;
  gym_id: string;
  name: string;
}

export interface PurchaseInput {
  id?: string;
  gym_id: string;
  outlet_id: string | null;
  owner_id: string;
  purchased_on: ISODate;
  pass_count: number;
  total_price_cents: number | null;
  expires_on: ISODate | null;
}

export interface UseInput {
  id?: string;
  gym_id: string;
  outlet_id: string | null;
  owner_id: string;
  /** null = someone outside the group. */
  used_by_id: string | null;
  used_on: ISODate;
  pass_count: number;
  /** Optional comment, at most MAX_NOTE_LENGTH characters. Blank is stored as none. */
  note?: string | null;
}

export const MAX_NOTE_LENGTH = 200;

export interface RepaymentInput {
  id?: string;
  from_member_id: string;
  to_member_id: string;
  /** In minor units of `currency`. */
  amount_cents: number;
  paid_on: ISODate;
  /**
   * The currency that was paid, or null for the group's main currency. Left
   * out: a new repayment is in the main currency and an existing one keeps
   * what it has. The main currency is always stored as "none".
   */
  currency?: string | null;
}

/** Calls one Postgres function by name with named arguments. */
export type RpcCaller = (fn: string, args: Record<string, unknown>) => Promise<unknown>;
