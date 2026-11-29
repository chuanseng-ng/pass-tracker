/**
 * Pass-tracker core logic.
 *
 * Pure TypeScript: no React, no database, no clock. Raw rows go in; balances,
 * expiry warnings, shortfalls and debts come out. Nothing computed here is
 * ever stored, so editing or deleting a row simply means calling this again.
 *
 * Dates are ISO strings (YYYY-MM-DD) and compare correctly as plain strings.
 * Money is integer cents; debt sums keep exact fractions and are rounded to
 * cents only once per pair of people.
 */

// ---------------------------------------------------------------- row types

export type ISODate = string;

export interface Group {
  id: string;
  name: string;
  share_token: string;
  currency: string;
}

export interface Member {
  id: string;
  group_id: string;
  name: string;
  active: boolean;
  user_id: string | null;
}

export interface Gym {
  id: string;
  group_id: string;
  name: string;
  default_validity_days: number | null;
  /** A palette key chosen in Settings (src/lib/gymColors.ts); null or missing = automatic. Presentation only. */
  color?: string | null;
}

export interface Outlet {
  id: string;
  gym_id: string;
  name: string;
}

export interface Purchase {
  id: string;
  group_id: string;
  gym_id: string;
  outlet_id: string | null;
  /** The member who paid, and therefore owns the passes. */
  owner_id: string;
  purchased_on: ISODate;
  pass_count: number;
  total_price_cents: number | null;
  expires_on: ISODate | null;
  created_at: string;
}

export interface Use {
  id: string;
  group_id: string;
  gym_id: string;
  outlet_id: string | null;
  /** Whose passes were used. */
  owner_id: string;
  /** Who climbed. null = someone outside the group, who never owes anything. */
  used_by_id: string | null;
  used_on: ISODate;
  pass_count: number;
  /** Optional comment, e.g. "Sold to a friend". Text only; never affects the numbers. */
  note?: string | null;
  created_at: string;
}

export interface Repayment {
  id: string;
  group_id: string;
  from_member_id: string;
  to_member_id: string;
  amount_cents: number;
  paid_on: ISODate;
  created_at: string;
}

export interface GroupData {
  group: Group;
  members: Member[];
  gyms: Gym[];
  outlets: Outlet[];
  purchases: Purchase[];
  uses: Use[];
  repayments: Repayment[];
}

/** The only rows the ledger needs. */
export type LedgerRows = Pick<GroupData, 'purchases' | 'uses' | 'repayments'>;

// ------------------------------------------------------------- result types

export interface BatchState {
  purchase: Purchase;
  /** Passes not drawn by any use (whether or not the batch has expired). */
  remaining: number;
  /** True when the batch's expiry date is before `today`. */
  expired: boolean;
}

export interface Balance {
  ownerId: string;
  gymId: string;
  /** Usable passes: left in batches that have not expired as of today. */
  remaining: number;
  /** Every pass this owner ever bought at this gym. */
  purchasedTotal: number;
  /** Passes that were left in a batch when it expired. Nobody is charged. */
  lost: number;
  /** Soonest expiry among batches that still hold usable passes, if any has a date. */
  nextExpiry: ISODate | null;
}

export interface ExpiryWarning {
  ownerId: string;
  gymId: string;
  purchaseId: string;
  remaining: number;
  expiresOn: ISODate;
  daysLeft: number;
}

export interface Draw {
  purchaseId: string;
  passCount: number;
}

export interface UseResult {
  useId: string;
  draws: Draw[];
  /** Passes the use asked for that no batch could supply. */
  shortfall: number;
}

export interface Shortfall {
  useId: string;
  ownerId: string;
  gymId: string;
  usedOn: ISODate;
  passCount: number;
}

/** Priced passes one person used from another, grouped by gym and unit price. */
export interface DebtLine {
  debtorId: string;
  creditorId: string;
  gymId: string;
  passCount: number;
  /** Per-pass price in cents; can be fractional (e.g. 1000 / 3). */
  unitPriceCents: number;
}

/** Passes used from a batch whose price has not been entered yet. */
export interface UnpricedDebt {
  debtorId: string;
  creditorId: string;
  gymId: string;
  purchaseId: string;
  passCount: number;
}

export interface PairDebt {
  /** Net direction: `debtorId` owes `creditorId` `amountCents`. */
  debtorId: string;
  creditorId: string;
  /** Net amount after netting both directions and repayments. Never negative. */
  amountCents: number;
  lines: DebtLine[];
  /** Repayments already made in the net direction (debtor to creditor). */
  repaidByDebtorCents: number;
  /** Repayments made the other way (creditor to debtor). */
  repaidByCreditorCents: number;
  unpriced: UnpricedDebt[];
}

export interface Ledger {
  today: ISODate;
  batches: BatchState[];
  balances: Balance[];
  expiring: ExpiryWarning[];
  useResults: Map<string, UseResult>;
  shortfalls: Shortfall[];
  /** Only pairs with money outstanding or unpriced passes between them. */
  debts: PairDebt[];
}

export interface MemberSummary {
  owedToMeCents: number;
  owedToMeFrom: string[];
  iOweCents: number;
  iOweTo: string[];
  /** Unpriced passes others used from my batches. */
  unpricedOwedToMe: number;
  /** Unpriced passes I used from other people's batches. */
  unpricedIOwe: number;
}

export interface UseCandidate {
  /** Set when editing an existing use; that use is replaced. */
  id?: string;
  gym_id: string;
  owner_id: string;
  used_by_id: string | null;
  used_on: ISODate;
  pass_count: number;
}

export interface UsePreview {
  /** Passes this use would draw from batches. */
  drawn: number;
  /** Passes this use asks for that are not available on its date. */
  ownShortfall: number;
  /** Extra passes that other (later) uses would be short if this one is saved. */
  otherShortfall: number;
  /** True when saving would not create any new shortfall. */
  ok: boolean;
  /**
   * What the climber would owe the owner for the priced passes drawn, rounded
   * to cents. Zero when the climber is the owner.
   */
  costCents: number;
  /** Passes drawn from batches with no price (someone else's passes only). */
  unpricedPasses: number;
}

/** Batches expiring within this many days show up as "expiring soon". */
export const DEFAULT_EXPIRY_WARNING_DAYS = 90;

// -------------------------------------------------------------------- dates

function toUtcDay(date: ISODate): number {
  const [y, m, d] = date.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: ISODate, to: ISODate): number {
  return toUtcDay(to) - toUtcDay(from);
}

export function addDays(date: ISODate, days: number): ISODate {
  return new Date((toUtcDay(date) + days) * 86_400_000).toISOString().slice(0, 10);
}

/** A batch can still be used on its expiry date; it is expired from the next day. */
export function isExpiredOn(expiresOn: ISODate | null, date: ISODate): boolean {
  return expiresOn !== null && expiresOn < date;
}

// ---------------------------------------------------------- exact fractions

interface Frac {
  n: bigint;
  d: bigint;
}

const ZERO: Frac = { n: 0n, d: 1n };

function gcd(a: bigint, b: bigint): bigint {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b !== 0n) [a, b] = [b, a % b];
  return a === 0n ? 1n : a;
}

function frac(n: number | bigint, d: number | bigint = 1n): Frac {
  const nn = BigInt(n);
  const dd = BigInt(d);
  const g = gcd(nn, dd);
  return { n: nn / g, d: dd / g };
}

function add(a: Frac, b: Frac): Frac {
  return frac(a.n * b.d + b.n * a.d, a.d * b.d);
}

function sub(a: Frac, b: Frac): Frac {
  return frac(a.n * b.d - b.n * a.d, a.d * b.d);
}

/** Round to the nearest integer, halves away from zero. */
function roundFrac(f: Frac): number {
  const negative = f.n < 0n;
  const abs = negative ? -f.n : f.n;
  const rounded = (2n * abs + f.d) / (2n * f.d);
  return Number(negative ? -rounded : rounded);
}

// ------------------------------------------------------------------ helpers

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Draw order within one owner's batches at one gym. */
function compareBatches(a: Purchase, b: Purchase): number {
  if (a.expires_on !== b.expires_on) {
    if (a.expires_on === null) return 1;
    if (b.expires_on === null) return -1;
    return cmp(a.expires_on, b.expires_on);
  }
  return cmp(a.purchased_on, b.purchased_on) || cmp(a.created_at, b.created_at) || cmp(a.id, b.id);
}

function compareUses(a: Use, b: Use): number {
  return cmp(a.used_on, b.used_on) || cmp(a.created_at, b.created_at) || cmp(a.id, b.id);
}

const key = (...parts: string[]) => parts.join('|');

// --------------------------------------------------------------- the ledger

export function computeLedger(
  rows: LedgerRows,
  today: ISODate,
  expiryWarningDays: number = DEFAULT_EXPIRY_WARNING_DAYS,
): Ledger {
  // 1. Batches, grouped per owner per gym in draw order.
  const batches: BatchState[] = rows.purchases.map((purchase) => ({
    purchase,
    remaining: purchase.pass_count,
    expired: isExpiredOn(purchase.expires_on, today),
  }));
  const byOwnerGym = new Map<string, BatchState[]>();
  for (const batch of batches) {
    const k = key(batch.purchase.owner_id, batch.purchase.gym_id);
    const list = byOwnerGym.get(k);
    if (list) list.push(batch);
    else byOwnerGym.set(k, [batch]);
  }
  for (const list of byOwnerGym.values()) list.sort((a, b) => compareBatches(a.purchase, b.purchase));

  // 2. Uses in date order draw from batches; uses of someone else's passes create debt.
  const useResults = new Map<string, UseResult>();
  const shortfalls: Shortfall[] = [];
  const owed = new Map<string, Frac>(); // "debtor|creditor" -> exact cents
  const lineMap = new Map<string, DebtLine>();
  const unpricedMap = new Map<string, UnpricedDebt>();

  for (const use of [...rows.uses].sort(compareUses)) {
    let need = use.pass_count;
    const draws: Draw[] = [];
    for (const batch of byOwnerGym.get(key(use.owner_id, use.gym_id)) ?? []) {
      if (need <= 0) break;
      const p = batch.purchase;
      if (batch.remaining <= 0 || p.purchased_on > use.used_on || isExpiredOn(p.expires_on, use.used_on)) continue;
      const take = Math.min(need, batch.remaining);
      batch.remaining -= take;
      need -= take;
      draws.push({ purchaseId: p.id, passCount: take });

      // Debts are only between members: the owner's own use, or a use by
      // someone outside the group, takes passes but owes nothing.
      if (use.used_by_id === null || use.used_by_id === use.owner_id) continue;
      if (p.total_price_cents === null) {
        const k = key(use.used_by_id, use.owner_id, p.id);
        const existing = unpricedMap.get(k);
        if (existing) existing.passCount += take;
        else {
          unpricedMap.set(k, {
            debtorId: use.used_by_id,
            creditorId: use.owner_id,
            gymId: p.gym_id,
            purchaseId: p.id,
            passCount: take,
          });
        }
      } else {
        const unit = frac(p.total_price_cents, p.pass_count);
        const cost = frac(BigInt(take) * unit.n, unit.d);
        const pairKey = key(use.used_by_id, use.owner_id);
        owed.set(pairKey, add(owed.get(pairKey) ?? ZERO, cost));
        const lineKey = key(pairKey, p.gym_id, `${unit.n}/${unit.d}`);
        const line = lineMap.get(lineKey);
        if (line) line.passCount += take;
        else {
          lineMap.set(lineKey, {
            debtorId: use.used_by_id,
            creditorId: use.owner_id,
            gymId: p.gym_id,
            passCount: take,
            unitPriceCents: Number(unit.n) / Number(unit.d),
          });
        }
      }
    }
    useResults.set(use.id, { useId: use.id, draws, shortfall: need });
    if (need > 0) {
      shortfalls.push({ useId: use.id, ownerId: use.owner_id, gymId: use.gym_id, usedOn: use.used_on, passCount: need });
    }
  }

  // 3. Balances and expiry warnings, as of today.
  const balances: Balance[] = [];
  const expiring: ExpiryWarning[] = [];
  for (const list of byOwnerGym.values()) {
    const first = list[0].purchase;
    const balance: Balance = {
      ownerId: first.owner_id,
      gymId: first.gym_id,
      remaining: 0,
      purchasedTotal: 0,
      lost: 0,
      nextExpiry: null,
    };
    for (const batch of list) {
      const p = batch.purchase;
      balance.purchasedTotal += p.pass_count;
      if (batch.expired) {
        balance.lost += batch.remaining;
        continue;
      }
      balance.remaining += batch.remaining;
      if (batch.remaining > 0 && p.expires_on !== null) {
        if (balance.nextExpiry === null || p.expires_on < balance.nextExpiry) balance.nextExpiry = p.expires_on;
        const daysLeft = daysBetween(today, p.expires_on);
        if (daysLeft <= expiryWarningDays) {
          expiring.push({
            ownerId: p.owner_id,
            gymId: p.gym_id,
            purchaseId: p.id,
            remaining: batch.remaining,
            expiresOn: p.expires_on,
            daysLeft,
          });
        }
      }
    }
    balances.push(balance);
  }
  expiring.sort((a, b) => cmp(a.expiresOn, b.expiresOn) || cmp(a.purchaseId, b.purchaseId));

  // 4. Debts: net both directions and repayments per pair, round once.
  const repaid = new Map<string, number>(); // "from|to" -> cents
  for (const r of rows.repayments) {
    const k = key(r.from_member_id, r.to_member_id);
    repaid.set(k, (repaid.get(k) ?? 0) + r.amount_cents);
  }
  const pairs = new Map<string, [string, string]>();
  const notePair = (x: string, y: string) => {
    if (x === y) return;
    const [a, b] = x < y ? [x, y] : [y, x];
    pairs.set(key(a, b), [a, b]);
  };
  for (const k of owed.keys()) notePair(...(k.split('|') as [string, string]));
  for (const k of repaid.keys()) notePair(...(k.split('|') as [string, string]));
  for (const u of unpricedMap.values()) notePair(u.debtorId, u.creditorId);

  const debts: PairDebt[] = [];
  for (const [a, b] of pairs.values()) {
    const aOwesB = sub(
      add(owed.get(key(a, b)) ?? ZERO, frac(repaid.get(key(b, a)) ?? 0)),
      add(owed.get(key(b, a)) ?? ZERO, frac(repaid.get(key(a, b)) ?? 0)),
    );
    const net = roundFrac(aOwesB);
    const unpriced = [...unpricedMap.values()].filter(
      (u) => (u.debtorId === a && u.creditorId === b) || (u.debtorId === b && u.creditorId === a),
    );
    if (net === 0 && unpriced.length === 0) continue;
    // With nothing priced outstanding, point the pair the way the unpriced passes go.
    const aIsDebtor = net > 0 || (net === 0 && unpriced[0].debtorId === a);
    const [debtorId, creditorId] = aIsDebtor ? [a, b] : [b, a];
    debts.push({
      debtorId,
      creditorId,
      amountCents: Math.abs(net),
      lines: [...lineMap.values()].filter(
        (l) => (l.debtorId === a && l.creditorId === b) || (l.debtorId === b && l.creditorId === a),
      ),
      repaidByDebtorCents: repaid.get(key(debtorId, creditorId)) ?? 0,
      repaidByCreditorCents: repaid.get(key(creditorId, debtorId)) ?? 0,
      unpriced,
    });
  }
  debts.sort((x, y) => y.amountCents - x.amountCents || cmp(x.debtorId, y.debtorId) || cmp(x.creditorId, y.creditorId));

  return { today, batches, balances, expiring, useResults, shortfalls, debts };
}

// ------------------------------------------------------------------ queries

export function balanceFor(ledger: Ledger, ownerId: string, gymId: string): Balance {
  return (
    ledger.balances.find((b) => b.ownerId === ownerId && b.gymId === gymId) ?? {
      ownerId,
      gymId,
      remaining: 0,
      purchasedTotal: 0,
      lost: 0,
      nextExpiry: null,
    }
  );
}

export function memberSummary(ledger: Ledger, memberId: string): MemberSummary {
  const summary: MemberSummary = {
    owedToMeCents: 0,
    owedToMeFrom: [],
    iOweCents: 0,
    iOweTo: [],
    unpricedOwedToMe: 0,
    unpricedIOwe: 0,
  };
  for (const debt of ledger.debts) {
    if (debt.amountCents > 0 && debt.creditorId === memberId) {
      summary.owedToMeCents += debt.amountCents;
      summary.owedToMeFrom.push(debt.debtorId);
    }
    if (debt.amountCents > 0 && debt.debtorId === memberId) {
      summary.iOweCents += debt.amountCents;
      summary.iOweTo.push(debt.creditorId);
    }
    for (const u of debt.unpriced) {
      if (u.creditorId === memberId) summary.unpricedOwedToMe += u.passCount;
      if (u.debtorId === memberId) summary.unpricedIOwe += u.passCount;
    }
  }
  return summary;
}

/**
 * What would happen if this use were saved (or, with `id`, if an existing use
 * were changed to this). Used to stop a new use that would overdraw and to
 * show the "X will owe Y" note. Imported history is never blocked by this;
 * it only guards the form.
 */
export function previewUse(rows: LedgerRows, candidate: UseCandidate, today: ISODate): UsePreview {
  const PREVIEW_ID = candidate.id ?? '￿-preview';
  const existing = candidate.id ? rows.uses.find((u) => u.id === candidate.id) : undefined;
  const otherUses = rows.uses.filter((u) => u.id !== candidate.id);
  const sameOwnerGym = (s: Shortfall) => s.ownerId === candidate.owner_id && s.gymId === candidate.gym_id;

  const before = computeLedger({ ...rows, uses: otherUses }, today);
  const shortBefore = before.shortfalls.filter(sameOwnerGym).reduce((n, s) => n + s.passCount, 0);

  const use: Use = {
    id: PREVIEW_ID,
    group_id: existing?.group_id ?? '',
    outlet_id: null,
    gym_id: candidate.gym_id,
    owner_id: candidate.owner_id,
    used_by_id: candidate.used_by_id,
    used_on: candidate.used_on,
    pass_count: candidate.pass_count,
    // A new use sorts after everything already entered for the same day.
    created_at: existing?.created_at ?? '￿',
  };
  const after = computeLedger({ ...rows, uses: [...otherUses, use] }, today);
  const result = after.useResults.get(PREVIEW_ID)!;
  const shortAfter = after.shortfalls.filter(sameOwnerGym).reduce((n, s) => n + s.passCount, 0);
  const otherShortfall = Math.max(0, shortAfter - shortBefore - result.shortfall);

  let cost = ZERO;
  let unpricedPasses = 0;
  if (candidate.used_by_id !== null && candidate.used_by_id !== candidate.owner_id) {
    const purchases = new Map(rows.purchases.map((p) => [p.id, p]));
    for (const draw of result.draws) {
      const p = purchases.get(draw.purchaseId)!;
      if (p.total_price_cents === null) unpricedPasses += draw.passCount;
      else cost = add(cost, frac(BigInt(draw.passCount) * BigInt(p.total_price_cents), p.pass_count));
    }
  }

  return {
    drawn: candidate.pass_count - result.shortfall,
    ownShortfall: result.shortfall,
    otherShortfall,
    ok: result.shortfall === 0 && otherShortfall === 0,
    costCents: roundFrac(cost),
    unpricedPasses,
  };
}
