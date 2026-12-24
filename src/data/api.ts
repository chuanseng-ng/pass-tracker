import type {
  AttendanceStatus,
  ClockTime,
  Group,
  GroupData,
  Gym,
  ISODate,
  Member,
  Outlet,
  Purchase,
  Repayment,
  Session,
  Use,
} from '../core/ledger';

/**
 * The one interface the UI uses to reach stored data.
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
  /**
   * `currency` is the group's main currency; left out, it is SGD. `timeZone`
   * is its home time zone; left out or not a known zone, it is Asia/Singapore.
   */
  createGroup(name: string, memberNames: string[], currency?: string, timeZone?: string): Promise<Group>;
  getGroupData(token: string): Promise<GroupData>;
  /**
   * Changes the group's main currency. Refused once anything is recorded in
   * the main currency (a priced purchase at a gym with no currency of its
   * own, or a repayment), because that would relabel what people owe.
   */
  setGroupCurrency(token: string, currency: string): Promise<Group>;
  /**
   * Changes the group's home time zone (an IANA name). Always allowed: it only
   * changes how session times at gyms with no zone of their own convert.
   */
  setGroupTimeZone(token: string, timeZone: string): Promise<Group>;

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

  saveSession(token: string, input: SessionInput): Promise<Session>;
  /** Deletes the session and its answers. Uses logged from it stay, unlinked. */
  deleteSession(token: string, id: string): Promise<void>;
  /** Sets one member's answer for a session; null clears it ("no answer yet"). */
  setAttendance(token: string, sessionId: string, memberId: string, status: AttendanceStatus | null): Promise<void>;

  /**
   * The key of a member's personal calendar feed, created the first time it
   * is asked for. The feed's address ends in it (src/lib/calendarLinks.ts).
   * The key only reads that member's planned sessions; it is not the group
   * link and opens nothing else.
   */
  getFeedKey(token: string, memberId: string): Promise<string>;
  /** Replaces the member's feed key and returns the new one. The old address stops working. */
  resetFeedKey(token: string, memberId: string): Promise<string>;
}

export interface SessionInput {
  id?: string;
  /** Exactly one of `gym_id` and `place_name` (a one-time place) is given. */
  gym_id: string | null;
  outlet_id: string | null;
  place_name: string | null;
  /** Only kept for a one-time place: its IANA zone, or null for the group's. */
  time_zone: string | null;
  session_date: ISODate;
  /** "HH:MM" at the place; null = time to be decided. */
  start_time: ClockTime | null;
  /** Needs a start time and must be after it. */
  end_time: ClockTime | null;
  /** At most MAX_NOTE_LENGTH characters. Blank is stored as none. */
  note: string | null;
  /** Only when creating: the member planning it. */
  created_by?: string | null;
  /**
   * Only when creating: the members to mark Going. Left out, the creator is
   * marked Going; given, exactly these are.
   */
  going?: string[];
}

export const MAX_PLACE_NAME_LENGTH = 60;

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
  /**
   * An IANA time zone for a gym abroad, or null for "the group's". Left out:
   * a new gym uses the group's and an existing gym keeps what it has.
   */
  time_zone?: string | null;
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
  /** null = a pass from outside the group: a visit only. Then `used_by_id` must be a member. */
  owner_id: string | null;
  /** null = someone outside the group. */
  used_by_id: string | null;
  used_on: ISODate;
  pass_count: number;
  /** Optional comment, at most MAX_NOTE_LENGTH characters. Blank is stored as none. */
  note?: string | null;
  /**
   * The session this use was logged from, which must be at the same gym, or
   * null for none. Left out: a new use has none, and an existing use keeps its
   * session unless it moves to another gym.
   */
  session_id?: string | null;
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
