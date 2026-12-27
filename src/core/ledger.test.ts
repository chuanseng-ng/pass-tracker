import { describe, expect, it } from 'vitest';
import {
  addDays,
  balanceFor,
  computeLedger,
  currenciesInUse,
  daysBetween,
  gymCurrency,
  gymCurrencyLocked,
  isExpiredOn,
  mainCurrencyLocked,
  memberSummary,
  previewUse,
  type LedgerRows,
  type Purchase,
  type Repayment,
  type Use,
} from './ledger';

// Synthetic data only: members Ana, Ben, Cho; gyms G1, G2.
const ANA = 'm-ana';
const BEN = 'm-ben';
const CHO = 'm-cho';
const G1 = 'g-1';
const G2 = 'g-2';
const TODAY = '2030-06-15';

let seq = 0;
const stamp = () => `2030-01-01T00:00:${String(++seq).padStart(6, '0')}Z`;

function purchase(p: Partial<Purchase> & { id: string }): Purchase {
  return {
    group_id: 'grp',
    gym_id: G1,
    outlet_id: null,
    owner_id: ANA,
    purchased_on: '2030-01-01',
    pass_count: 10,
    total_price_cents: 20000,
    expires_on: null,
    created_at: stamp(),
    ...p,
  };
}

function use(u: Partial<Use> & { id: string }): Use {
  return {
    group_id: 'grp',
    gym_id: G1,
    outlet_id: null,
    owner_id: ANA,
    used_by_id: ANA,
    used_on: '2030-02-01',
    pass_count: 1,
    created_at: stamp(),
    ...u,
  };
}

function repayment(r: Partial<Repayment> & { id: string }): Repayment {
  return {
    group_id: 'grp',
    from_member_id: BEN,
    to_member_id: ANA,
    amount_cents: 1000,
    paid_on: '2030-03-01',
    created_at: stamp(),
    ...r,
  };
}

const rows = (r: Partial<LedgerRows>): LedgerRows => ({ purchases: [], uses: [], repayments: [], ...r });
const remainingOf = (ledger: ReturnType<typeof computeLedger>, purchaseId: string) =>
  ledger.batches.find((b) => b.purchase.id === purchaseId)!.remaining;

describe('date helpers', () => {
  it('counts whole days and adds days across month and year ends', () => {
    expect(daysBetween('2030-01-01', '2030-01-31')).toBe(30);
    expect(daysBetween('2030-03-01', '2030-02-27')).toBe(-2);
    expect(addDays('2030-12-31', 1)).toBe('2031-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2030-01-01', 90)).toBe('2030-04-01');
  });

  it('treats the expiry date itself as still valid', () => {
    expect(isExpiredOn('2030-05-01', '2030-05-01')).toBe(false);
    expect(isExpiredOn('2030-05-01', '2030-05-02')).toBe(true);
    expect(isExpiredOn(null, '2999-01-01')).toBe(false);
  });
});

describe('balances', () => {
  it('is empty for no data', () => {
    const ledger = computeLedger(rows({}), TODAY);
    expect(ledger.balances).toEqual([]);
    expect(ledger.debts).toEqual([]);
    expect(balanceFor(ledger, ANA, G1).remaining).toBe(0);
  });

  it('is kept per owner per gym', () => {
    const ledger = computeLedger(
      rows({
        purchases: [
          purchase({ id: 'p1', owner_id: ANA, gym_id: G1, pass_count: 10 }),
          purchase({ id: 'p2', owner_id: ANA, gym_id: G2, pass_count: 5 }),
          purchase({ id: 'p3', owner_id: BEN, gym_id: G1, pass_count: 8 }),
        ],
        uses: [
          use({ id: 'u1', owner_id: ANA, gym_id: G1, pass_count: 3 }),
          use({ id: 'u2', owner_id: BEN, used_by_id: BEN, gym_id: G1, pass_count: 1 }),
        ],
      }),
      TODAY,
    );
    expect(balanceFor(ledger, ANA, G1)).toMatchObject({ remaining: 7, purchasedTotal: 10, validTotal: 10 });
    expect(balanceFor(ledger, ANA, G2)).toMatchObject({ remaining: 5, purchasedTotal: 5 });
    expect(balanceFor(ledger, BEN, G1)).toMatchObject({ remaining: 7, purchasedTotal: 8 });
    expect(balanceFor(ledger, BEN, G2)).toMatchObject({ remaining: 0, purchasedTotal: 0, validTotal: 0 });
  });

  it('sums several purchases by the same owner', () => {
    const ledger = computeLedger(
      rows({
        purchases: [purchase({ id: 'p1', pass_count: 6 }), purchase({ id: 'p2', pass_count: 10, purchased_on: '2030-01-20' })],
        uses: [use({ id: 'u1', pass_count: 7 })],
      }),
      TODAY,
    );
    expect(balanceFor(ledger, ANA, G1)).toMatchObject({ remaining: 9, purchasedTotal: 16 });
  });

  it('counts only the purchases that still hold usable passes in the valid total', () => {
    const bought = [
      purchase({ id: 'p1', pass_count: 6 }),
      purchase({ id: 'p2', pass_count: 10, purchased_on: '2030-01-20' }),
      purchase({ id: 'p3', pass_count: 4, purchased_on: '2030-03-01' }),
    ];
    const spent = use({ id: 'u1', used_on: '2030-04-01' });
    const after = (passes: number) => balanceFor(computeLedger(rows({ purchases: bought, uses: passes ? [{ ...spent, pass_count: passes }] : [] }), TODAY), ANA, G1);
    // Nothing used: all three count.
    expect(after(0)).toMatchObject({ remaining: 20, validTotal: 20, purchasedTotal: 20 });
    // The oldest is part used: it still counts in full.
    expect(after(5)).toMatchObject({ remaining: 15, validTotal: 20 });
    // The oldest is used up exactly: it drops out.
    expect(after(6)).toMatchObject({ remaining: 14, validTotal: 14 });
    // Two used up and the third started.
    expect(after(17)).toMatchObject({ remaining: 3, validTotal: 4 });
    // Everything used: nothing is valid.
    expect(after(20)).toMatchObject({ remaining: 0, validTotal: 0, purchasedTotal: 20 });
  });

  it('leaves an expired purchase out of the valid total, used or not', () => {
    const ledger = computeLedger(
      rows({
        purchases: [purchase({ id: 'old', pass_count: 6, expires_on: '2030-05-31' }), purchase({ id: 'new', pass_count: 10, purchased_on: '2030-03-01', expires_on: '2030-12-31' })],
        uses: [use({ id: 'u1', pass_count: 4 }), use({ id: 'u2', used_on: '2030-06-10', pass_count: 3 })],
      }),
      TODAY,
    );
    expect(balanceFor(ledger, ANA, G1)).toMatchObject({ remaining: 7, validTotal: 10, purchasedTotal: 16, lost: 2 });
  });

  it('keeps each owner and gym’s valid total apart', () => {
    const ledger = computeLedger(
      rows({
        purchases: [purchase({ id: 'p1', pass_count: 5 }), purchase({ id: 'p2', pass_count: 8, owner_id: BEN }), purchase({ id: 'p3', pass_count: 3, gym_id: G2 })],
        uses: [use({ id: 'u1', pass_count: 5 })],
      }),
      TODAY,
    );
    expect(balanceFor(ledger, ANA, G1)).toMatchObject({ remaining: 0, validTotal: 0 });
    expect(balanceFor(ledger, BEN, G1)).toMatchObject({ remaining: 8, validTotal: 8 });
    expect(balanceFor(ledger, ANA, G2)).toMatchObject({ remaining: 3, validTotal: 3 });
  });

  it('counts a purchase and a use made on the same day, whatever order they were entered', () => {
    const u = use({ id: 'u1', used_on: '2030-01-01', pass_count: 3 });
    const p = purchase({ id: 'p1', purchased_on: '2030-01-01' });
    const ledger = computeLedger(rows({ purchases: [p], uses: [u] }), TODAY);
    expect(balanceFor(ledger, ANA, G1).remaining).toBe(7);
    expect(ledger.shortfalls).toEqual([]);
  });
});

describe('draw order', () => {
  it('draws from the soonest-expiring batch first', () => {
    const ledger = computeLedger(
      rows({
        purchases: [
          purchase({ id: 'late', expires_on: '2030-12-31', pass_count: 5 }),
          purchase({ id: 'soon', expires_on: '2030-08-01', pass_count: 5, purchased_on: '2030-01-10' }),
        ],
        uses: [use({ id: 'u1', pass_count: 6 })],
      }),
      TODAY,
    );
    expect(remainingOf(ledger, 'soon')).toBe(0);
    expect(remainingOf(ledger, 'late')).toBe(4);
    expect(ledger.useResults.get('u1')!.draws).toEqual([
      { purchaseId: 'soon', passCount: 5 },
      { purchaseId: 'late', passCount: 1 },
    ]);
  });

  it('draws batches with no expiry date last', () => {
    const ledger = computeLedger(
      rows({
        purchases: [
          purchase({ id: 'undated', expires_on: null, pass_count: 5 }),
          purchase({ id: 'dated', expires_on: '2031-01-01', pass_count: 5, purchased_on: '2030-01-20' }),
        ],
        uses: [use({ id: 'u1', pass_count: 2 })],
      }),
      TODAY,
    );
    expect(remainingOf(ledger, 'dated')).toBe(3);
    expect(remainingOf(ledger, 'undated')).toBe(5);
  });

  it('breaks expiry ties by earliest purchase, then by entry order', () => {
    const ledger = computeLedger(
      rows({
        purchases: [
          purchase({ id: 'second', purchased_on: '2030-01-05', pass_count: 2 }),
          purchase({ id: 'first', purchased_on: '2030-01-02', pass_count: 2 }),
          purchase({ id: 'third', purchased_on: '2030-01-05', pass_count: 2 }),
        ],
        uses: [use({ id: 'u1', pass_count: 3 })],
      }),
      TODAY,
    );
    expect(remainingOf(ledger, 'first')).toBe(0);
    expect(remainingOf(ledger, 'second')).toBe(1);
    expect(remainingOf(ledger, 'third')).toBe(2);
  });

  it('does not draw from a batch bought after the use date', () => {
    const ledger = computeLedger(
      rows({
        purchases: [
          purchase({ id: 'future', purchased_on: '2030-03-01', expires_on: '2030-04-01', pass_count: 5 }),
          purchase({ id: 'old', purchased_on: '2030-01-01', expires_on: '2030-12-01', pass_count: 5 }),
        ],
        uses: [use({ id: 'u1', used_on: '2030-02-01', pass_count: 2 })],
      }),
      TODAY,
    );
    expect(remainingOf(ledger, 'future')).toBe(5);
    expect(remainingOf(ledger, 'old')).toBe(3);
  });

  it('does not draw from a batch that had expired by the use date, but does on the expiry date', () => {
    const ledger = computeLedger(
      rows({
        purchases: [
          purchase({ id: 'short', expires_on: '2030-02-10', pass_count: 5 }),
          purchase({ id: 'long', expires_on: '2030-12-01', pass_count: 5 }),
        ],
        uses: [
          use({ id: 'on-expiry-day', used_on: '2030-02-10', pass_count: 1 }),
          use({ id: 'day-after', used_on: '2030-02-11', pass_count: 1 }),
        ],
      }),
      TODAY,
    );
    expect(remainingOf(ledger, 'short')).toBe(4);
    expect(remainingOf(ledger, 'long')).toBe(4);
  });

  it('processes uses in date order, ties by entry order', () => {
    // Entered out of order: the later use must not take the cheap batch first.
    const later = use({ id: 'later', used_on: '2030-03-01', used_by_id: BEN, pass_count: 1 });
    const earlier = use({ id: 'earlier', used_on: '2030-02-01', used_by_id: CHO, pass_count: 1 });
    const ledger = computeLedger(
      rows({
        purchases: [
          purchase({ id: 'cheap', expires_on: '2030-06-30', pass_count: 1, total_price_cents: 1000 }),
          purchase({ id: 'dear', expires_on: '2030-12-31', pass_count: 1, total_price_cents: 3000 }),
        ],
        uses: [later, earlier],
      }),
      TODAY,
    );
    expect(ledger.useResults.get('earlier')!.draws).toEqual([{ purchaseId: 'cheap', passCount: 1 }]);
    expect(ledger.useResults.get('later')!.draws).toEqual([{ purchaseId: 'dear', passCount: 1 }]);

    const sameDayFirst = use({ id: 'a', used_on: '2030-02-01', used_by_id: BEN, created_at: '2030-02-01T10:00:00Z' });
    const sameDaySecond = use({ id: 'b', used_on: '2030-02-01', used_by_id: CHO, created_at: '2030-02-01T11:00:00Z' });
    const tie = computeLedger(
      rows({
        purchases: [
          purchase({ id: 'cheap', expires_on: '2030-06-30', pass_count: 1, total_price_cents: 1000 }),
          purchase({ id: 'dear', expires_on: '2030-12-31', pass_count: 1, total_price_cents: 3000 }),
        ],
        uses: [sameDaySecond, sameDayFirst],
      }),
      TODAY,
    );
    expect(tie.useResults.get('a')!.draws[0].purchaseId).toBe('cheap');
    expect(tie.useResults.get('b')!.draws[0].purchaseId).toBe('dear');
  });
});

describe('a pass from outside the group', () => {
  const bought = [purchase({ id: 'p1', pass_count: 10 })];

  it('takes no pass, is never short, and nobody owes anything', () => {
    const ledger = computeLedger(
      rows({
        purchases: bought,
        uses: [use({ id: 'day', owner_id: null, used_by_id: BEN }), use({ id: 'own', owner_id: null, used_by_id: ANA, pass_count: 3 })],
      }),
      TODAY,
    );
    expect(balanceFor(ledger, ANA, G1)).toMatchObject({ remaining: 10, validTotal: 10 });
    expect(ledger.useResults.get('day')).toEqual({ useId: 'day', draws: [], shortfall: 0 });
    expect(ledger.useResults.get('own')).toEqual({ useId: 'own', draws: [], shortfall: 0 });
    expect(ledger.shortfalls).toEqual([]);
    expect(ledger.debts).toEqual([]);
  });

  it('is not short even at a gym where nobody has passes', () => {
    const ledger = computeLedger(rows({ purchases: [], uses: [use({ id: 'day', owner_id: null, used_by_id: BEN, gym_id: G2 })] }), TODAY);
    expect(ledger.shortfalls).toEqual([]);
    expect(ledger.balances).toEqual([]);
  });

  it('leaves the group passes used the same day as they were', () => {
    const uses = [use({ id: 'u1', used_by_id: BEN, pass_count: 2 })];
    const without = computeLedger(rows({ purchases: bought, uses }), TODAY);
    const withVisit = computeLedger(rows({ purchases: bought, uses: [...uses, use({ id: 'day', owner_id: null, used_by_id: CHO })] }), TODAY);
    expect(withVisit.debts).toEqual(without.debts);
    expect(withVisit.balances).toEqual(without.balances);
    expect(balanceFor(withVisit, ANA, G1).remaining).toBe(8);
  });
});

describe('expiry', () => {
  it('drops expired leftovers from the balance and charges nobody', () => {
    const ledger = computeLedger(
      rows({
        purchases: [purchase({ id: 'p1', expires_on: '2030-05-31', pass_count: 10 })],
        uses: [use({ id: 'u1', pass_count: 4 })],
      }),
      TODAY,
    );
    expect(balanceFor(ledger, ANA, G1)).toMatchObject({ remaining: 0, lost: 6, purchasedTotal: 10, validTotal: 0, nextExpiry: null });
    expect(ledger.batches[0].expired).toBe(true);
    expect(ledger.debts).toEqual([]);
  });

  it('keeps a batch in the balance on its expiry date', () => {
    const ledger = computeLedger(rows({ purchases: [purchase({ id: 'p1', expires_on: TODAY, pass_count: 3 })] }), TODAY);
    expect(balanceFor(ledger, ANA, G1)).toMatchObject({ remaining: 3, lost: 0, nextExpiry: TODAY });
  });

  it('reports the soonest expiry among batches that still hold passes', () => {
    const ledger = computeLedger(
      rows({
        purchases: [
          purchase({ id: 'used-up', expires_on: '2030-07-01', pass_count: 2 }),
          purchase({ id: 'next', expires_on: '2030-09-01', pass_count: 2 }),
          purchase({ id: 'undated', expires_on: null, pass_count: 2 }),
        ],
        uses: [use({ id: 'u1', pass_count: 2 })],
      }),
      TODAY,
    );
    expect(balanceFor(ledger, ANA, G1)).toMatchObject({ remaining: 4, nextExpiry: '2030-09-01' });
  });

  it('warns about batches expiring within the warning window, soonest first', () => {
    const ledger = computeLedger(
      rows({
        purchases: [
          purchase({ id: 'far', expires_on: addDays(TODAY, 91), pass_count: 2 }),
          purchase({ id: 'edge', expires_on: addDays(TODAY, 90), pass_count: 2 }),
          purchase({ id: 'near', gym_id: G2, expires_on: addDays(TODAY, 10), pass_count: 5 }),
          purchase({ id: 'empty', owner_id: BEN, expires_on: addDays(TODAY, 5), pass_count: 1 }),
          purchase({ id: 'gone', owner_id: CHO, expires_on: addDays(TODAY, -1), pass_count: 1 }),
          purchase({ id: 'undated', owner_id: CHO, gym_id: G2, expires_on: null, pass_count: 1 }),
        ],
        uses: [
          use({ id: 'u1', gym_id: G2, pass_count: 2 }),
          use({ id: 'u2', owner_id: BEN, used_by_id: BEN, pass_count: 1 }),
        ],
      }),
      TODAY,
    );
    expect(ledger.expiring).toEqual([
      { ownerId: ANA, gymId: G2, purchaseId: 'near', remaining: 3, expiresOn: addDays(TODAY, 10), daysLeft: 10 },
      { ownerId: ANA, gymId: G1, purchaseId: 'edge', remaining: 2, expiresOn: addDays(TODAY, 90), daysLeft: 90 },
    ]);
    expect(computeLedger(rows({ purchases: [purchase({ id: 'x', expires_on: addDays(TODAY, 20) })] }), TODAY, 14).expiring).toEqual([]);
  });
});

describe('shortfalls', () => {
  it('tolerates a use that exceeds the available passes and reports the shortfall', () => {
    const ledger = computeLedger(
      rows({
        purchases: [purchase({ id: 'p1', pass_count: 2, total_price_cents: 4000 })],
        uses: [use({ id: 'u1', pass_count: 5, used_by_id: BEN })],
      }),
      TODAY,
    );
    expect(balanceFor(ledger, ANA, G1).remaining).toBe(0);
    expect(ledger.useResults.get('u1')).toEqual({ useId: 'u1', draws: [{ purchaseId: 'p1', passCount: 2 }], shortfall: 3 });
    expect(ledger.shortfalls).toEqual([{ useId: 'u1', ownerId: ANA, gymId: G1, usedOn: '2030-02-01', passCount: 3 }]);
    // Only the passes actually drawn are charged.
    expect(ledger.debts[0].amountCents).toBe(4000);
  });

  it('reports a use with no purchase at all', () => {
    const ledger = computeLedger(rows({ uses: [use({ id: 'u1', pass_count: 2 })] }), TODAY);
    expect(ledger.shortfalls).toHaveLength(1);
    expect(ledger.shortfalls[0].passCount).toBe(2);
    expect(ledger.balances).toEqual([]);
  });

  it('does not let a short use eat into a later purchase', () => {
    const ledger = computeLedger(
      rows({
        purchases: [purchase({ id: 'p1', purchased_on: '2030-03-01', pass_count: 5 })],
        uses: [use({ id: 'u1', used_on: '2030-02-01', pass_count: 2 })],
      }),
      TODAY,
    );
    expect(ledger.shortfalls[0].passCount).toBe(2);
    expect(balanceFor(ledger, ANA, G1).remaining).toBe(5);
  });
});

describe('debts', () => {
  it('creates no debt when owners use their own passes', () => {
    const ledger = computeLedger(rows({ purchases: [purchase({ id: 'p1' })], uses: [use({ id: 'u1', pass_count: 4 })] }), TODAY);
    expect(ledger.debts).toEqual([]);
  });

  it('charges the climber the batch price per pass', () => {
    const ledger = computeLedger(
      rows({
        purchases: [purchase({ id: 'p1', pass_count: 10, total_price_cents: 17450 })],
        uses: [use({ id: 'u1', used_by_id: BEN, pass_count: 2 })],
      }),
      TODAY,
    );
    expect(ledger.debts).toEqual([
      {
        debtorId: BEN,
        creditorId: ANA,
        currency: 'SGD',
        amountCents: 3490,
        lines: [{ debtorId: BEN, creditorId: ANA, gymId: G1, currency: 'SGD', passCount: 2, unitPriceCents: 1745 }],
        repaidByDebtorCents: 0,
        repaidByCreditorCents: 0,
        unpriced: [],
      },
    ]);
  });

  it('prices each pass by the batch it was drawn from', () => {
    const ledger = computeLedger(
      rows({
        purchases: [
          purchase({ id: 'cheap', expires_on: '2030-07-01', pass_count: 2, total_price_cents: 2000 }),
          purchase({ id: 'dear', expires_on: '2030-12-01', pass_count: 2, total_price_cents: 5000 }),
        ],
        uses: [use({ id: 'u1', used_by_id: BEN, pass_count: 3 })],
      }),
      TODAY,
    );
    expect(ledger.debts[0].amountCents).toBe(2 * 1000 + 1 * 2500);
    expect(ledger.debts[0].lines).toHaveLength(2);
  });

  it('keeps full precision and rounds only the final pair figure', () => {
    // 3 passes for S$10.00 is 333.33.. cents each. Three single uses sum to
    // exactly S$10.00, not 3 x S$3.33 = S$9.99.
    const p = purchase({ id: 'p1', pass_count: 3, total_price_cents: 1000 });
    const three = computeLedger(
      rows({
        purchases: [p],
        uses: [
          use({ id: 'u1', used_by_id: BEN }),
          use({ id: 'u2', used_by_id: BEN, used_on: '2030-02-02' }),
          use({ id: 'u3', used_by_id: BEN, used_on: '2030-02-03' }),
        ],
      }),
      TODAY,
    );
    expect(three.debts[0].amountCents).toBe(1000);
    expect(three.debts[0].lines).toEqual([
      { debtorId: BEN, creditorId: ANA, gymId: G1, currency: 'SGD', passCount: 3, unitPriceCents: 1000 / 3 },
    ]);

    const one = computeLedger(rows({ purchases: [p], uses: [use({ id: 'u1', used_by_id: BEN })] }), TODAY);
    expect(one.debts[0].amountCents).toBe(333);
    const two = computeLedger(rows({ purchases: [p], uses: [use({ id: 'u1', used_by_id: BEN, pass_count: 2 })] }), TODAY);
    expect(two.debts[0].amountCents).toBe(667);
  });

  it('rounds half a cent up', () => {
    const ledger = computeLedger(
      rows({
        purchases: [purchase({ id: 'p1', pass_count: 2, total_price_cents: 1001 })],
        uses: [use({ id: 'u1', used_by_id: BEN })],
      }),
      TODAY,
    );
    expect(ledger.debts[0].amountCents).toBe(501);
  });

  it('nets debts per pair so only the difference shows', () => {
    const ledger = computeLedger(
      rows({
        purchases: [
          purchase({ id: 'ana', owner_id: ANA, pass_count: 10, total_price_cents: 20000 }),
          purchase({ id: 'ben', owner_id: BEN, gym_id: G2, pass_count: 10, total_price_cents: 15000 }),
        ],
        uses: [
          use({ id: 'u1', owner_id: ANA, used_by_id: BEN, pass_count: 1 }), // Ben owes Ana 20.00
          use({ id: 'u2', owner_id: BEN, used_by_id: ANA, gym_id: G2, pass_count: 3 }), // Ana owes Ben 45.00
        ],
      }),
      TODAY,
    );
    expect(ledger.debts).toHaveLength(1);
    expect(ledger.debts[0]).toMatchObject({ debtorId: ANA, creditorId: BEN, amountCents: 2500 });
    expect(ledger.debts[0].lines).toHaveLength(2);
  });

  it('drops a pair whose debts cancel out exactly', () => {
    const ledger = computeLedger(
      rows({
        purchases: [purchase({ id: 'ana', owner_id: ANA }), purchase({ id: 'ben', owner_id: BEN })],
        uses: [use({ id: 'u1', owner_id: ANA, used_by_id: BEN }), use({ id: 'u2', owner_id: BEN, used_by_id: ANA })],
      }),
      TODAY,
    );
    expect(ledger.debts).toEqual([]);
  });

  it('keeps separate pairs separate', () => {
    const ledger = computeLedger(
      rows({
        purchases: [purchase({ id: 'p1', pass_count: 10, total_price_cents: 10000 })],
        uses: [use({ id: 'u1', used_by_id: BEN, pass_count: 2 }), use({ id: 'u2', used_by_id: CHO, pass_count: 1 })],
      }),
      TODAY,
    );
    expect(ledger.debts.map((d) => [d.debtorId, d.creditorId, d.amountCents])).toEqual([
      [BEN, ANA, 2000],
      [CHO, ANA, 1000],
    ]);
  });

  it('reduces debt by repayments, including partial ones', () => {
    const base = {
      purchases: [purchase({ id: 'p1', pass_count: 10, total_price_cents: 17450 })],
      uses: [use({ id: 'u1', used_by_id: BEN, pass_count: 2 })],
    };
    const partial = computeLedger(rows({ ...base, repayments: [repayment({ id: 'r1', amount_cents: 1000 })] }), TODAY);
    expect(partial.debts[0]).toMatchObject({ debtorId: BEN, creditorId: ANA, amountCents: 2490, repaidByDebtorCents: 1000 });

    const full = computeLedger(
      rows({ ...base, repayments: [repayment({ id: 'r1', amount_cents: 1000 }), repayment({ id: 'r2', amount_cents: 2490 })] }),
      TODAY,
    );
    expect(full.debts).toEqual([]);
  });

  it('flips the direction when someone repays more than they owe', () => {
    const ledger = computeLedger(
      rows({
        purchases: [purchase({ id: 'p1', pass_count: 10, total_price_cents: 10000 })],
        uses: [use({ id: 'u1', used_by_id: BEN })],
        repayments: [repayment({ id: 'r1', amount_cents: 1500 })],
      }),
      TODAY,
    );
    expect(ledger.debts[0]).toMatchObject({
      debtorId: ANA,
      creditorId: BEN,
      amountCents: 500,
      repaidByDebtorCents: 0,
      repaidByCreditorCents: 1500,
    });
  });

  it('reports passes from an unpriced batch as a count with no amount', () => {
    const ledger = computeLedger(
      rows({
        purchases: [purchase({ id: 'p1', total_price_cents: null })],
        uses: [use({ id: 'u1', used_by_id: BEN }), use({ id: 'u2', used_by_id: BEN, used_on: '2030-02-05', pass_count: 2 })],
      }),
      TODAY,
    );
    expect(ledger.debts).toEqual([
      {
        debtorId: BEN,
        creditorId: ANA,
        currency: 'SGD',
        amountCents: 0,
        lines: [],
        repaidByDebtorCents: 0,
        repaidByCreditorCents: 0,
        unpriced: [{ debtorId: BEN, creditorId: ANA, gymId: G1, currency: 'SGD', purchaseId: 'p1', passCount: 3 }],
      },
    ]);
  });

  it('turns unpriced passes into money once the price is set', () => {
    const uses = [use({ id: 'u1', used_by_id: BEN, pass_count: 3 })];
    const priced = computeLedger(rows({ purchases: [purchase({ id: 'p1', total_price_cents: 12000 })], uses }), TODAY);
    expect(priced.debts[0]).toMatchObject({ amountCents: 3600, unpriced: [] });
  });

  it('shows priced and unpriced amounts side by side for one pair', () => {
    const ledger = computeLedger(
      rows({
        purchases: [
          purchase({ id: 'priced', expires_on: '2030-07-01', pass_count: 1, total_price_cents: 1800 }),
          purchase({ id: 'unpriced', pass_count: 5, total_price_cents: null }),
        ],
        uses: [use({ id: 'u1', used_by_id: BEN, pass_count: 3 })],
      }),
      TODAY,
    );
    expect(ledger.debts[0]).toMatchObject({ debtorId: BEN, creditorId: ANA, amountCents: 1800 });
    expect(ledger.debts[0].unpriced).toEqual([
      { debtorId: BEN, creditorId: ANA, gymId: G1, currency: 'SGD', purchaseId: 'unpriced', passCount: 2 },
    ]);
  });

  it('treats a batch priced at zero as free, not as unpriced', () => {
    const ledger = computeLedger(
      rows({ purchases: [purchase({ id: 'p1', total_price_cents: 0 })], uses: [use({ id: 'u1', used_by_id: BEN })] }),
      TODAY,
    );
    expect(ledger.debts).toEqual([]);
  });

  it('does not charge for passes lost to expiry', () => {
    const ledger = computeLedger(
      rows({
        purchases: [purchase({ id: 'p1', expires_on: '2030-03-01', pass_count: 10, total_price_cents: 10000 })],
        uses: [use({ id: 'u1', used_by_id: BEN, pass_count: 1 })],
      }),
      TODAY,
    );
    expect(ledger.debts).toHaveLength(1);
    expect(ledger.debts[0].amountCents).toBe(1000);
    expect(balanceFor(ledger, ANA, G1).lost).toBe(9);
  });

  it('recomputes from scratch when a row is edited or removed', () => {
    const p = purchase({ id: 'p1', pass_count: 10, total_price_cents: 10000 });
    const u = use({ id: 'u1', used_by_id: BEN, pass_count: 2 });
    expect(computeLedger(rows({ purchases: [p], uses: [u] }), TODAY).debts[0].amountCents).toBe(2000);
    expect(computeLedger(rows({ purchases: [{ ...p, total_price_cents: 15000 }], uses: [u] }), TODAY).debts[0].amountCents).toBe(3000);
    expect(computeLedger(rows({ purchases: [p], uses: [] }), TODAY).debts).toEqual([]);
    expect(balanceFor(computeLedger(rows({ purchases: [p], uses: [] }), TODAY), ANA, G1).remaining).toBe(10);
  });
});

describe('memberSummary', () => {
  it('totals what a member is owed and owes across pairs', () => {
    const ledger = computeLedger(
      rows({
        purchases: [
          purchase({ id: 'ana', owner_id: ANA, pass_count: 10, total_price_cents: 10000 }),
          purchase({ id: 'cho', owner_id: CHO, gym_id: G2, pass_count: 4, total_price_cents: 10000 }),
          purchase({ id: 'cho-unpriced', owner_id: CHO, gym_id: G1, pass_count: 4, total_price_cents: null }),
        ],
        uses: [
          use({ id: 'u1', owner_id: ANA, used_by_id: BEN, pass_count: 2 }),
          use({ id: 'u2', owner_id: ANA, used_by_id: CHO, pass_count: 1 }),
          use({ id: 'u3', owner_id: CHO, used_by_id: ANA, gym_id: G2, pass_count: 2 }),
          use({ id: 'u4', owner_id: CHO, used_by_id: ANA, gym_id: G1, pass_count: 1 }),
        ],
      }),
      TODAY,
    );
    // Everything is in one currency, so there is exactly one entry each.
    expect(memberSummary(ledger, ANA)).toEqual([
      {
        currency: 'SGD',
        owedToMeCents: 2000,
        owedToMeFrom: [BEN],
        iOweCents: 4000,
        iOweTo: [CHO],
        unpricedOwedToMe: 0,
        unpricedIOwe: 1,
      },
    ]);
    expect(memberSummary(ledger, CHO)).toMatchObject([{ currency: 'SGD', owedToMeCents: 4000, iOweCents: 0, unpricedOwedToMe: 1 }]);
    expect(memberSummary(ledger, 'nobody')).toEqual([
      { currency: 'SGD', owedToMeCents: 0, owedToMeFrom: [], iOweCents: 0, iOweTo: [], unpricedOwedToMe: 0, unpricedIOwe: 0 },
    ]);
  });
});

describe('uses by someone outside the group', () => {
  const data = rows({
    purchases: [purchase({ id: 'p1', pass_count: 10, total_price_cents: 17450 })],
    uses: [use({ id: 'u1', used_by_id: null, pass_count: 3, note: 'Sold to a friend' })],
  });

  it('takes the passes off the owner’s balance', () => {
    expect(balanceFor(computeLedger(data, TODAY), ANA, G1).remaining).toBe(7);
  });

  it('creates no debt, priced or unpriced', () => {
    const ledger = computeLedger(data, TODAY);
    expect(ledger.debts).toEqual([]);
    // An unpriced batch would otherwise show up as an "unpriced passes owed" pair.
    const noPrice = rows({
      purchases: [purchase({ id: 'p1', total_price_cents: null })],
      uses: [use({ id: 'u1', used_by_id: null, pass_count: 2 })],
    });
    expect(computeLedger(noPrice, TODAY).debts).toEqual([]);
  });

  it('does not disturb debts between members on the same batch', () => {
    const mixed = rows({
      purchases: [purchase({ id: 'p1', pass_count: 10, total_price_cents: 17450 })],
      uses: [use({ id: 'u1', used_by_id: null, pass_count: 3 }), use({ id: 'u2', used_by_id: BEN, pass_count: 2 })],
    });
    const ledger = computeLedger(mixed, TODAY);
    expect(balanceFor(ledger, ANA, G1).remaining).toBe(5);
    expect(ledger.debts).toHaveLength(1);
    expect(ledger.debts[0]).toMatchObject({ debtorId: BEN, creditorId: ANA, amountCents: 3490 });
  });

  it('still reports a shortfall when it overdraws', () => {
    const over = rows({
      purchases: [purchase({ id: 'p1', pass_count: 2 })],
      uses: [use({ id: 'u1', used_by_id: null, pass_count: 5 })],
    });
    expect(computeLedger(over, TODAY).useResults.get('u1')?.shortfall).toBe(3);
  });

  it('a comment never changes the numbers', () => {
    const plain = rows({
      purchases: [purchase({ id: 'p1', pass_count: 10, total_price_cents: 17450 })],
      uses: [use({ id: 'u1', used_by_id: BEN, pass_count: 2 })],
    });
    const commented = rows({
      purchases: plain.purchases,
      uses: [{ ...plain.uses[0], note: 'Gifted' }],
    });
    const a = computeLedger(plain, TODAY);
    const b = computeLedger(commented, TODAY);
    expect(b.debts).toEqual(a.debts);
    expect(balanceFor(b, ANA, G1)).toEqual(balanceFor(a, ANA, G1));
  });

  it('previews as costing nothing', () => {
    const preview = previewUse(data, { gym_id: G1, owner_id: ANA, used_by_id: null, used_on: '2030-03-01', pass_count: 2 }, TODAY);
    expect(preview).toMatchObject({ ok: true, drawn: 2, costCents: 0, unpricedPasses: 0 });
  });

  it('previews an overdraw as not allowed', () => {
    const preview = previewUse(data, { gym_id: G1, owner_id: ANA, used_by_id: null, used_on: '2030-03-01', pass_count: 8 }, TODAY);
    expect(preview).toMatchObject({ ok: false, ownShortfall: 1 });
  });
});

describe('previewUse', () => {
  const data = rows({
    purchases: [
      purchase({ id: 'p1', pass_count: 3, total_price_cents: 5235 }),
      purchase({ id: 'p2', owner_id: CHO, pass_count: 4, total_price_cents: null }),
    ],
    uses: [use({ id: 'u1', pass_count: 1 })],
  });
  const candidate = { gym_id: G1, owner_id: ANA, used_by_id: BEN, used_on: '2030-03-01', pass_count: 1 };

  it('gives the amount the climber will owe', () => {
    expect(previewUse(data, candidate, TODAY)).toEqual({
      drawn: 1,
      ownShortfall: 0,
      otherShortfall: 0,
      ok: true,
      currency: 'SGD',
      costCents: 1745,
      unpricedPasses: 0,
    });
  });

  it('costs nothing when owners use their own passes', () => {
    expect(previewUse(data, { ...candidate, used_by_id: ANA }, TODAY)).toMatchObject({ ok: true, costCents: 0 });
  });

  it('flags a use that would overdraw', () => {
    expect(previewUse(data, { ...candidate, pass_count: 3 }, TODAY)).toMatchObject({
      ok: false,
      drawn: 2,
      ownShortfall: 1,
      costCents: 3490,
    });
  });

  it('flags a use dated before the passes were bought', () => {
    expect(previewUse(data, { ...candidate, used_on: '2029-12-31' }, TODAY)).toMatchObject({ ok: false, ownShortfall: 1, drawn: 0 });
  });

  it('flags a use dated after the batch expired', () => {
    const expiring = rows({ purchases: [purchase({ id: 'p1', expires_on: '2030-02-28' })] });
    expect(previewUse(expiring, { ...candidate, used_on: '2030-02-28' }, TODAY).ok).toBe(true);
    expect(previewUse(expiring, { ...candidate, used_on: '2030-03-01' }, TODAY).ok).toBe(false);
  });

  it('flags a backdated use that would leave a later use short', () => {
    const full = rows({
      purchases: [purchase({ id: 'p1', pass_count: 2 })],
      uses: [use({ id: 'u1', used_on: '2030-04-01', pass_count: 2 })],
    });
    expect(previewUse(full, { ...candidate, used_on: '2030-03-01' }, TODAY)).toMatchObject({
      ok: false,
      ownShortfall: 0,
      otherShortfall: 1,
    });
  });

  it('counts passes from an unpriced batch instead of costing them', () => {
    expect(previewUse(data, { ...candidate, owner_id: CHO, pass_count: 2 }, TODAY)).toMatchObject({
      ok: true,
      costCents: 0,
      unpricedPasses: 2,
    });
  });

  it('replaces the use being edited instead of counting it twice', () => {
    const full = rows({ purchases: [purchase({ id: 'p1', pass_count: 2 })], uses: [use({ id: 'u1', pass_count: 2 })] });
    expect(previewUse(full, { ...candidate, id: 'u1', pass_count: 2 }, TODAY).ok).toBe(true);
    expect(previewUse(full, { ...candidate, id: 'u1', pass_count: 3 }, TODAY)).toMatchObject({ ok: false, ownShortfall: 1 });
    expect(previewUse(full, { ...candidate, pass_count: 1 }, TODAY).ok).toBe(false);
  });

  it('does not blame a new use for shortfalls that already exist', () => {
    const messy = rows({
      purchases: [purchase({ id: 'p1', purchased_on: '2030-02-01', pass_count: 5 })],
      uses: [use({ id: 'old', used_on: '2030-01-15', pass_count: 2 })],
    });
    expect(previewUse(messy, { ...candidate, pass_count: 5 }, TODAY).ok).toBe(true);
  });
});

// ------------------------------------------------------------- currencies
//
// The group's main currency is SGD. G1 and G2 have no currency of their own;
// KL is a gym in Malaysia (MYR, two decimals) and TOKYO one in Japan (JPY, no
// minor unit). Amounts are minor units of the currency: cents, sen, whole yen.

const KL = 'g-kl';
const TOKYO = 'g-tokyo';
const GYMS = [
  { id: G1, currency: null },
  { id: G2 },
  { id: KL, currency: 'MYR' },
  { id: TOKYO, currency: 'JPY' },
];
const multi = (r: Partial<LedgerRows>): LedgerRows => ({ ...rows(r), group: { currency: 'SGD' }, gyms: GYMS, ...r });
/** Debts as [debtor, creditor, currency, amount], in ledger order. */
const brief = (ledger: ReturnType<typeof computeLedger>) =>
  ledger.debts.map((d) => [d.debtorId, d.creditorId, d.currency, d.amountCents]);

describe('a single currency behaves as before', () => {
  const data = {
    purchases: [
      purchase({ id: 'ana', owner_id: ANA, pass_count: 10, total_price_cents: 20000 }),
      purchase({ id: 'ben', owner_id: BEN, gym_id: G2, pass_count: 10, total_price_cents: 15000 }),
      purchase({ id: 'cho', owner_id: CHO, gym_id: G2, pass_count: 4, total_price_cents: null }),
    ],
    uses: [
      use({ id: 'u1', owner_id: ANA, used_by_id: BEN, pass_count: 1 }),
      use({ id: 'u2', owner_id: BEN, used_by_id: ANA, gym_id: G2, pass_count: 3 }),
      use({ id: 'u3', owner_id: CHO, used_by_id: ANA, gym_id: G2, pass_count: 1 }),
    ],
    repayments: [repayment({ id: 'r1', from_member_id: ANA, to_member_id: BEN, amount_cents: 500 })],
  };

  it('gives the same result whether or not the gyms and group are passed, when every gym inherits', () => {
    const bare = computeLedger(rows(data), TODAY);
    const inheriting = computeLedger(
      { ...rows(data), group: { currency: 'SGD' }, gyms: [{ id: G1, currency: null }, { id: G2 }] },
      TODAY,
    );
    expect(inheriting).toEqual(bare);
    expect(brief(bare)).toEqual([
      [ANA, BEN, 'SGD', 2000],
      [ANA, CHO, 'SGD', 0],
    ]);
    expect(bare.mainCurrency).toBe('SGD');
  });

  it('treats a gym pinned to the main currency like one that inherits it', () => {
    const pinned = computeLedger(
      { ...rows(data), group: { currency: 'SGD' }, gyms: [{ id: G1, currency: 'SGD' }, { id: G2, currency: null }] },
      TODAY,
    );
    expect(pinned.debts).toEqual(computeLedger(rows(data), TODAY).debts);
  });

  it('uses the group’s main currency, whatever it is', () => {
    const ringgit = computeLedger({ ...rows(data), group: { currency: 'MYR' }, gyms: [{ id: G1 }, { id: G2 }] }, TODAY);
    expect(ringgit.mainCurrency).toBe('MYR');
    expect(brief(ringgit)).toEqual([
      [ANA, BEN, 'MYR', 2000],
      [ANA, CHO, 'MYR', 0],
    ]);
    expect(memberSummary(ringgit, 'nobody')[0].currency).toBe('MYR');
  });
});

describe('debts in more than one currency', () => {
  it('keeps two currencies between the same pair as two separate debts', () => {
    // "Ben owes Ana S$34.90 and RM 45.00".
    const ledger = computeLedger(
      multi({
        purchases: [
          purchase({ id: 'sg', gym_id: G1, pass_count: 10, total_price_cents: 17450 }),
          purchase({ id: 'my', gym_id: KL, pass_count: 10, total_price_cents: 22500 }),
        ],
        uses: [use({ id: 'u1', gym_id: G1, used_by_id: BEN, pass_count: 2 }), use({ id: 'u2', gym_id: KL, used_by_id: BEN, pass_count: 2 })],
      }),
      TODAY,
    );
    expect(ledger.debts).toEqual([
      {
        debtorId: BEN,
        creditorId: ANA,
        currency: 'SGD',
        amountCents: 3490,
        lines: [{ debtorId: BEN, creditorId: ANA, gymId: G1, currency: 'SGD', passCount: 2, unitPriceCents: 1745 }],
        repaidByDebtorCents: 0,
        repaidByCreditorCents: 0,
        unpriced: [],
      },
      {
        debtorId: BEN,
        creditorId: ANA,
        currency: 'MYR',
        amountCents: 4500,
        lines: [{ debtorId: BEN, creditorId: ANA, gymId: KL, currency: 'MYR', passCount: 2, unitPriceCents: 2250 }],
        repaidByDebtorCents: 0,
        repaidByCreditorCents: 0,
        unpriced: [],
      },
    ]);
  });

  it('never adds amounts of different currencies together', () => {
    const ledger = computeLedger(
      multi({
        purchases: [
          purchase({ id: 'sg', gym_id: G1, pass_count: 1, total_price_cents: 1000 }),
          purchase({ id: 'my', gym_id: KL, pass_count: 1, total_price_cents: 1000 }),
          purchase({ id: 'jp', gym_id: TOKYO, pass_count: 1, total_price_cents: 1000 }),
        ],
        uses: [
          use({ id: 'u1', gym_id: G1, used_by_id: BEN }),
          use({ id: 'u2', gym_id: KL, used_by_id: BEN }),
          use({ id: 'u3', gym_id: TOKYO, used_by_id: BEN }),
        ],
      }),
      TODAY,
    );
    expect(brief(ledger)).toEqual([
      [BEN, ANA, 'SGD', 1000],
      [BEN, ANA, 'JPY', 1000],
      [BEN, ANA, 'MYR', 1000],
    ]);
  });

  it('does not net opposite directions in different currencies', () => {
    // Ben owes Ana S$20.00; Ana owes Ben RM 45.00. In one currency this would
    // net to a single figure (see "nets debts per pair"); here both stand.
    const ledger = computeLedger(
      multi({
        purchases: [
          purchase({ id: 'ana', owner_id: ANA, gym_id: G1, pass_count: 10, total_price_cents: 20000 }),
          purchase({ id: 'ben', owner_id: BEN, gym_id: KL, pass_count: 10, total_price_cents: 15000 }),
        ],
        uses: [
          use({ id: 'u1', owner_id: ANA, used_by_id: BEN, gym_id: G1, pass_count: 1 }),
          use({ id: 'u2', owner_id: BEN, used_by_id: ANA, gym_id: KL, pass_count: 3 }),
        ],
      }),
      TODAY,
    );
    expect(brief(ledger)).toEqual([
      [BEN, ANA, 'SGD', 2000],
      [ANA, BEN, 'MYR', 4500],
    ]);
    expect(ledger.debts[0].lines).toHaveLength(1);
    expect(ledger.debts[1].lines).toHaveLength(1);
  });

  it('still nets both directions within one currency', () => {
    const ledger = computeLedger(
      multi({
        purchases: [
          purchase({ id: 'ana-my', owner_id: ANA, gym_id: KL, pass_count: 10, total_price_cents: 20000 }),
          purchase({ id: 'ben-my', owner_id: BEN, gym_id: KL, pass_count: 10, total_price_cents: 15000 }),
          purchase({ id: 'ana-sg', owner_id: ANA, gym_id: G1, pass_count: 10, total_price_cents: 10000 }),
        ],
        uses: [
          use({ id: 'u1', owner_id: ANA, used_by_id: BEN, gym_id: KL, pass_count: 1 }), // Ben owes Ana RM 20
          use({ id: 'u2', owner_id: BEN, used_by_id: ANA, gym_id: KL, pass_count: 3 }), // Ana owes Ben RM 45
          use({ id: 'u3', owner_id: ANA, used_by_id: BEN, gym_id: G1, pass_count: 1 }), // Ben owes Ana S$10
        ],
      }),
      TODAY,
    );
    expect(brief(ledger)).toEqual([
      [BEN, ANA, 'SGD', 1000],
      [ANA, BEN, 'MYR', 2500],
    ]);
    expect(ledger.debts[1].lines).toHaveLength(2);
  });

  it('drops only the currency whose debts cancel out', () => {
    const ledger = computeLedger(
      multi({
        purchases: [
          purchase({ id: 'ana-my', owner_id: ANA, gym_id: KL }),
          purchase({ id: 'ben-my', owner_id: BEN, gym_id: KL }),
          purchase({ id: 'ana-jp', owner_id: ANA, gym_id: TOKYO, pass_count: 5, total_price_cents: 15000 }),
        ],
        uses: [
          use({ id: 'u1', owner_id: ANA, used_by_id: BEN, gym_id: KL }),
          use({ id: 'u2', owner_id: BEN, used_by_id: ANA, gym_id: KL }),
          use({ id: 'u3', owner_id: ANA, used_by_id: BEN, gym_id: TOKYO }),
        ],
      }),
      TODAY,
    );
    expect(brief(ledger)).toEqual([[BEN, ANA, 'JPY', 3000]]);
  });

  it('lists the main currency first, then the others by code, and sorts by size only within a currency', () => {
    const ledger = computeLedger(
      multi({
        purchases: [
          purchase({ id: 'sg', gym_id: G1, pass_count: 10, total_price_cents: 1000 }),
          purchase({ id: 'my', gym_id: KL, pass_count: 10, total_price_cents: 50000 }),
          purchase({ id: 'jp', gym_id: TOKYO, pass_count: 10, total_price_cents: 900000 }),
        ],
        uses: [
          use({ id: 'u1', gym_id: TOKYO, used_by_id: BEN }),
          use({ id: 'u2', gym_id: KL, used_by_id: BEN }),
          use({ id: 'u3', gym_id: KL, used_by_id: CHO, pass_count: 2 }),
          use({ id: 'u4', gym_id: G1, used_by_id: CHO }),
        ],
      }),
      TODAY,
    );
    expect(brief(ledger)).toEqual([
      [CHO, ANA, 'SGD', 100],
      [BEN, ANA, 'JPY', 90000],
      [CHO, ANA, 'MYR', 10000],
      [BEN, ANA, 'MYR', 5000],
    ]);
  });
});

describe('repayments in a currency', () => {
  const base = {
    purchases: [
      purchase({ id: 'sg', gym_id: G1, pass_count: 10, total_price_cents: 17450 }),
      purchase({ id: 'my', gym_id: KL, pass_count: 10, total_price_cents: 22500 }),
      purchase({ id: 'jp', gym_id: TOKYO, pass_count: 5, total_price_cents: 15000 }),
    ],
    uses: [
      use({ id: 'u1', gym_id: G1, used_by_id: BEN, pass_count: 2 }), // S$34.90
      use({ id: 'u2', gym_id: KL, used_by_id: BEN, pass_count: 2 }), // RM 45.00
      use({ id: 'u3', gym_id: TOKYO, used_by_id: BEN, pass_count: 1 }), // JP¥3,000
    ],
  };

  it('only reduce the debt in the currency that was paid', () => {
    const ledger = computeLedger(multi({ ...base, repayments: [repayment({ id: 'r1', amount_cents: 2000, currency: 'MYR' })] }), TODAY);
    expect(brief(ledger)).toEqual([
      [BEN, ANA, 'SGD', 3490],
      [BEN, ANA, 'JPY', 3000],
      [BEN, ANA, 'MYR', 2500],
    ]);
    const [sgd, jpy, myr] = ledger.debts;
    expect(myr).toMatchObject({ repaidByDebtorCents: 2000, repaidByCreditorCents: 0 });
    expect(sgd).toMatchObject({ repaidByDebtorCents: 0, repaidByCreditorCents: 0 });
    expect(jpy).toMatchObject({ repaidByDebtorCents: 0, repaidByCreditorCents: 0 });
  });

  it('count against the main currency when they carry no currency', () => {
    for (const currency of [null, undefined, 'SGD']) {
      const ledger = computeLedger(multi({ ...base, repayments: [repayment({ id: 'r1', amount_cents: 1000, currency })] }), TODAY);
      expect(brief(ledger), String(currency)).toEqual([
        [BEN, ANA, 'SGD', 2490],
        [BEN, ANA, 'JPY', 3000],
        [BEN, ANA, 'MYR', 4500],
      ]);
    }
  });

  it('settle one currency completely and leave the others outstanding', () => {
    const ledger = computeLedger(
      multi({
        ...base,
        repayments: [repayment({ id: 'r1', amount_cents: 4500, currency: 'MYR' }), repayment({ id: 'r2', amount_cents: 3000, currency: 'JPY' })],
      }),
      TODAY,
    );
    expect(brief(ledger)).toEqual([[BEN, ANA, 'SGD', 3490]]);
  });

  it('flip the direction in that currency alone when someone overpays', () => {
    const ledger = computeLedger(multi({ ...base, repayments: [repayment({ id: 'r1', amount_cents: 5000, currency: 'MYR' })] }), TODAY);
    expect(brief(ledger)).toEqual([
      [BEN, ANA, 'SGD', 3490],
      [BEN, ANA, 'JPY', 3000],
      [ANA, BEN, 'MYR', 500],
    ]);
    expect(ledger.debts[2]).toMatchObject({ repaidByDebtorCents: 0, repaidByCreditorCents: 5000 });
  });

  it('are not offset by a repayment the other way in another currency', () => {
    const ledger = computeLedger(
      multi({
        ...base,
        repayments: [
          repayment({ id: 'r1', amount_cents: 1000, currency: 'MYR' }),
          repayment({ id: 'r2', from_member_id: ANA, to_member_id: BEN, amount_cents: 1000, currency: null }),
        ],
      }),
      TODAY,
    );
    expect(brief(ledger)).toEqual([
      [BEN, ANA, 'SGD', 4490],
      [BEN, ANA, 'JPY', 3000],
      [BEN, ANA, 'MYR', 3500],
    ]);
  });

  it('in a currency with nothing owed become a debt the other way in that currency', () => {
    const ledger = computeLedger(
      multi({ purchases: base.purchases, uses: [base.uses[0]], repayments: [repayment({ id: 'r1', amount_cents: 800, currency: 'JPY' })] }),
      TODAY,
    );
    expect(brief(ledger)).toEqual([
      [BEN, ANA, 'SGD', 3490],
      [ANA, BEN, 'JPY', 800],
    ]);
  });
});

describe('a currency with no minor unit', () => {
  it('charges whole units per pass', () => {
    const ledger = computeLedger(
      multi({
        purchases: [purchase({ id: 'jp', gym_id: TOKYO, pass_count: 5, total_price_cents: 15000 })],
        uses: [use({ id: 'u1', gym_id: TOKYO, used_by_id: BEN, pass_count: 2 })],
      }),
      TODAY,
    );
    expect(brief(ledger)).toEqual([[BEN, ANA, 'JPY', 6000]]);
    expect(ledger.debts[0].lines).toEqual([
      { debtorId: BEN, creditorId: ANA, gymId: TOKYO, currency: 'JPY', passCount: 2, unitPriceCents: 3000 },
    ]);
  });

  it('keeps full precision and rounds only the final figure, to a whole unit', () => {
    // 3 passes for JP¥1,000 is 333.33.. yen each. There is no smaller unit to
    // round to, so one pass is JP¥333, two are JP¥667, and three are exactly JP¥1,000.
    const p = purchase({ id: 'jp', gym_id: TOKYO, pass_count: 3, total_price_cents: 1000 });
    const single = [1, 2, 3].map((passes) => use({ id: `u${passes}`, gym_id: TOKYO, used_by_id: BEN, pass_count: passes }));
    const amountFor = (passes: number) =>
      computeLedger(multi({ purchases: [p], uses: [single[passes - 1]] }), TODAY).debts[0].amountCents;
    expect(amountFor(1)).toBe(333);
    expect(amountFor(2)).toBe(667);
    expect(amountFor(3)).toBe(1000);

    const three = computeLedger(
      multi({
        purchases: [p],
        uses: [
          use({ id: 'u1', gym_id: TOKYO, used_by_id: BEN }),
          use({ id: 'u2', gym_id: TOKYO, used_by_id: BEN, used_on: '2030-02-02' }),
          use({ id: 'u3', gym_id: TOKYO, used_by_id: BEN, used_on: '2030-02-03' }),
        ],
      }),
      TODAY,
    );
    expect(three.debts[0].amountCents).toBe(1000);
    expect(three.debts[0].lines[0].unitPriceCents).toBe(1000 / 3);
  });

  it('rounds half a unit up', () => {
    const ledger = computeLedger(
      multi({
        purchases: [purchase({ id: 'jp', gym_id: TOKYO, pass_count: 2, total_price_cents: 1001 })],
        uses: [use({ id: 'u1', gym_id: TOKYO, used_by_id: BEN })],
      }),
      TODAY,
    );
    expect(ledger.debts[0].amountCents).toBe(501);
  });

  it('rounds each currency on its own', () => {
    // A third of a yen and a third of a cent are both dropped separately;
    // they are never pooled across currencies.
    const ledger = computeLedger(
      multi({
        purchases: [
          purchase({ id: 'jp', gym_id: TOKYO, pass_count: 3, total_price_cents: 1000 }),
          purchase({ id: 'sg', gym_id: G1, pass_count: 3, total_price_cents: 1000 }),
        ],
        uses: [use({ id: 'u1', gym_id: TOKYO, used_by_id: BEN }), use({ id: 'u2', gym_id: G1, used_by_id: BEN, pass_count: 2 })],
      }),
      TODAY,
    );
    expect(brief(ledger)).toEqual([
      [BEN, ANA, 'SGD', 667],
      [BEN, ANA, 'JPY', 333],
    ]);
  });

  it('takes a part repayment in whole units', () => {
    const ledger = computeLedger(
      multi({
        purchases: [purchase({ id: 'jp', gym_id: TOKYO, pass_count: 3, total_price_cents: 1000 })],
        uses: [use({ id: 'u1', gym_id: TOKYO, used_by_id: BEN, pass_count: 2 })],
        repayments: [repayment({ id: 'r1', amount_cents: 300, currency: 'JPY' })],
      }),
      TODAY,
    );
    expect(brief(ledger)).toEqual([[BEN, ANA, 'JPY', 367]]);
  });
});

describe('unpriced passes per currency', () => {
  const data = multi({
    purchases: [
      purchase({ id: 'sg', gym_id: G1, pass_count: 10, total_price_cents: 17450 }),
      purchase({ id: 'jp-unpriced', gym_id: TOKYO, pass_count: 5, total_price_cents: null }),
      purchase({ id: 'my-unpriced', owner_id: BEN, gym_id: KL, pass_count: 5, total_price_cents: null }),
    ],
    uses: [
      use({ id: 'u1', gym_id: G1, used_by_id: BEN, pass_count: 2 }),
      use({ id: 'u2', gym_id: TOKYO, used_by_id: BEN, pass_count: 3 }),
      use({ id: 'u3', owner_id: BEN, used_by_id: ANA, gym_id: KL, pass_count: 1 }),
    ],
  });

  it('belong to the currency of the gym they were bought at', () => {
    const ledger = computeLedger(data, TODAY);
    expect(brief(ledger)).toEqual([
      [BEN, ANA, 'SGD', 3490],
      [BEN, ANA, 'JPY', 0],
      [ANA, BEN, 'MYR', 0],
    ]);
    const [sgd, jpy, myr] = ledger.debts;
    expect(sgd.unpriced).toEqual([]);
    expect(jpy.unpriced).toEqual([{ debtorId: BEN, creditorId: ANA, gymId: TOKYO, currency: 'JPY', purchaseId: 'jp-unpriced', passCount: 3 }]);
    // With no money outstanding in a currency, the entry points the way its unpriced passes go.
    expect(myr.unpriced).toEqual([{ debtorId: ANA, creditorId: BEN, gymId: KL, currency: 'MYR', purchaseId: 'my-unpriced', passCount: 1 }]);
  });

  it('turn into money in that currency once the price is set', () => {
    const priced = { ...data, purchases: data.purchases.map((p) => (p.id === 'jp-unpriced' ? { ...p, total_price_cents: 15000 } : p)) };
    const ledger = computeLedger(priced, TODAY);
    expect(brief(ledger)).toEqual([
      [BEN, ANA, 'SGD', 3490],
      [BEN, ANA, 'JPY', 9000],
      [ANA, BEN, 'MYR', 0],
    ]);
    expect(ledger.debts[1].unpriced).toEqual([]);
  });

  it('sit beside a priced amount in the same currency, apart from other currencies', () => {
    const ledger = computeLedger(
      multi({
        purchases: [
          purchase({ id: 'jp-priced', gym_id: TOKYO, expires_on: '2030-07-01', pass_count: 1, total_price_cents: 3000 }),
          purchase({ id: 'jp-unpriced', gym_id: TOKYO, pass_count: 5, total_price_cents: null }),
          purchase({ id: 'sg', gym_id: G1, pass_count: 10, total_price_cents: 17450 }),
        ],
        uses: [use({ id: 'u1', gym_id: TOKYO, used_by_id: BEN, pass_count: 3 }), use({ id: 'u2', gym_id: G1, used_by_id: BEN })],
      }),
      TODAY,
    );
    expect(brief(ledger)).toEqual([
      [BEN, ANA, 'SGD', 1745],
      [BEN, ANA, 'JPY', 3000],
    ]);
    expect(ledger.debts[0].unpriced).toEqual([]);
    expect(ledger.debts[1].unpriced).toHaveLength(1);
    expect(ledger.debts[1].unpriced[0]).toMatchObject({ currency: 'JPY', passCount: 2 });
  });
});

describe('memberSummary per currency', () => {
  const ledger = computeLedger(
    multi({
      purchases: [
        purchase({ id: 'ana-sg', owner_id: ANA, gym_id: G1, pass_count: 10, total_price_cents: 17450 }),
        purchase({ id: 'ana-my', owner_id: ANA, gym_id: KL, pass_count: 10, total_price_cents: 22500 }),
        purchase({ id: 'cho-jp', owner_id: CHO, gym_id: TOKYO, pass_count: 5, total_price_cents: 15000 }),
        purchase({ id: 'cho-my', owner_id: CHO, gym_id: KL, pass_count: 5, total_price_cents: null }),
      ],
      uses: [
        use({ id: 'u1', owner_id: ANA, used_by_id: BEN, gym_id: G1, pass_count: 2 }), // Ben owes Ana S$34.90
        use({ id: 'u2', owner_id: ANA, used_by_id: BEN, gym_id: KL, pass_count: 2 }), // Ben owes Ana RM 45.00
        use({ id: 'u3', owner_id: ANA, used_by_id: CHO, gym_id: KL, pass_count: 1 }), // Cho owes Ana RM 22.50
        use({ id: 'u4', owner_id: CHO, used_by_id: ANA, gym_id: TOKYO, pass_count: 1 }), // Ana owes Cho JP¥3,000
        use({ id: 'u5', owner_id: CHO, used_by_id: ANA, gym_id: KL, pass_count: 2 }), // unpriced, MYR
      ],
    }),
    TODAY,
  );

  it('gives one entry per currency, the main currency first, and never one total', () => {
    expect(memberSummary(ledger, ANA)).toEqual([
      { currency: 'SGD', owedToMeCents: 3490, owedToMeFrom: [BEN], iOweCents: 0, iOweTo: [], unpricedOwedToMe: 0, unpricedIOwe: 0 },
      { currency: 'JPY', owedToMeCents: 0, owedToMeFrom: [], iOweCents: 3000, iOweTo: [CHO], unpricedOwedToMe: 0, unpricedIOwe: 0 },
      { currency: 'MYR', owedToMeCents: 6750, owedToMeFrom: [BEN, CHO], iOweCents: 0, iOweTo: [], unpricedOwedToMe: 0, unpricedIOwe: 2 },
    ]);
  });

  it('leaves out currencies a member has nothing in', () => {
    expect(memberSummary(ledger, BEN).map((s) => [s.currency, s.iOweCents])).toEqual([
      ['SGD', 3490],
      ['MYR', 4500],
    ]);
    expect(memberSummary(ledger, CHO)).toEqual([
      { currency: 'JPY', owedToMeCents: 3000, owedToMeFrom: [ANA], iOweCents: 0, iOweTo: [], unpricedOwedToMe: 0, unpricedIOwe: 0 },
      { currency: 'MYR', owedToMeCents: 0, owedToMeFrom: [], iOweCents: 2250, iOweTo: [ANA], unpricedOwedToMe: 2, unpricedIOwe: 0 },
    ]);
  });

  it('gives someone with nothing outstanding one zero entry in the main currency', () => {
    expect(memberSummary(ledger, 'nobody')).toEqual([
      { currency: 'SGD', owedToMeCents: 0, owedToMeFrom: [], iOweCents: 0, iOweTo: [], unpricedOwedToMe: 0, unpricedIOwe: 0 },
    ]);
  });
});

describe('previewUse in a gym’s currency', () => {
  const data = multi({
    purchases: [
      purchase({ id: 'sg', gym_id: G1, pass_count: 10, total_price_cents: 17450 }),
      purchase({ id: 'my', gym_id: KL, pass_count: 10, total_price_cents: 22500 }),
      purchase({ id: 'jp', gym_id: TOKYO, pass_count: 3, total_price_cents: 1000 }),
    ],
  });
  const candidate = { owner_id: ANA, used_by_id: BEN, used_on: '2030-03-01', pass_count: 2 };

  it('reports the cost in the currency of the gym', () => {
    expect(previewUse(data, { ...candidate, gym_id: G1 }, TODAY)).toMatchObject({ ok: true, currency: 'SGD', costCents: 3490 });
    expect(previewUse(data, { ...candidate, gym_id: KL }, TODAY)).toMatchObject({ ok: true, currency: 'MYR', costCents: 4500 });
  });

  it('rounds a zero-decimal cost to whole units', () => {
    expect(previewUse(data, { ...candidate, gym_id: TOKYO }, TODAY)).toMatchObject({ ok: true, currency: 'JPY', costCents: 667 });
    expect(previewUse(data, { ...candidate, gym_id: TOKYO, pass_count: 1 }, TODAY)).toMatchObject({ currency: 'JPY', costCents: 333 });
  });

  it('still names the gym’s currency when nothing is owed', () => {
    expect(previewUse(data, { ...candidate, gym_id: KL, used_by_id: ANA }, TODAY)).toMatchObject({ currency: 'MYR', costCents: 0 });
    expect(previewUse(rows({ purchases: data.purchases }), { ...candidate, gym_id: KL }, TODAY)).toMatchObject({ currency: 'SGD', costCents: 4500 });
  });
});

describe('currency helpers and locks', () => {
  it('resolves a gym’s currency, falling back to the main one', () => {
    expect(gymCurrency({ currency: 'MYR' }, 'SGD')).toBe('MYR');
    expect(gymCurrency({ currency: null }, 'SGD')).toBe('SGD');
    expect(gymCurrency({}, 'JPY')).toBe('JPY');
    expect(gymCurrency(undefined, 'SGD')).toBe('SGD');
  });

  it('lists the currencies a group uses, main first, each once', () => {
    expect(currenciesInUse(multi({}))).toEqual(['SGD', 'MYR', 'JPY']);
    expect(currenciesInUse({ group: { currency: 'MYR' }, gyms: [{ id: G1 }, { id: KL, currency: 'MYR' }, { id: G2, currency: 'SGD' }] })).toEqual(['MYR', 'SGD']);
    expect(currenciesInUse(rows({}))).toEqual(['SGD']);
  });

  it('locks a gym’s currency once the gym has a purchase with a price', () => {
    const data = multi({
      purchases: [
        purchase({ id: 'unpriced', gym_id: KL, total_price_cents: null }),
        purchase({ id: 'free', gym_id: TOKYO, total_price_cents: 0 }),
      ],
    });
    expect(gymCurrencyLocked(data, KL)).toBe(false);
    // A price of zero is still a price.
    expect(gymCurrencyLocked(data, TOKYO)).toBe(true);
    expect(gymCurrencyLocked(data, G1)).toBe(false);
  });

  it('locks the main currency once a gym that inherits it has a priced purchase', () => {
    expect(mainCurrencyLocked(multi({}))).toBe(false);
    expect(mainCurrencyLocked(multi({ purchases: [purchase({ id: 'p', gym_id: G1, total_price_cents: null })] }))).toBe(false);
    expect(mainCurrencyLocked(multi({ purchases: [purchase({ id: 'p', gym_id: KL, total_price_cents: 22500 })] }))).toBe(false);
    expect(mainCurrencyLocked(multi({ purchases: [purchase({ id: 'p', gym_id: G1, total_price_cents: 17450 })] }))).toBe(true);
    expect(mainCurrencyLocked(multi({ purchases: [purchase({ id: 'p', gym_id: G2, total_price_cents: 0 })] }))).toBe(true);
  });

  it('locks the main currency once a repayment is recorded in it', () => {
    expect(mainCurrencyLocked(multi({ repayments: [repayment({ id: 'r', currency: 'MYR' })] }))).toBe(false);
    expect(mainCurrencyLocked(multi({ repayments: [repayment({ id: 'r', currency: null })] }))).toBe(true);
    expect(mainCurrencyLocked(multi({ repayments: [repayment({ id: 'r' })] }))).toBe(true);
  });
});

describe('indexed pair debt and unpriced isolation', () => {
  it('isolates priced lines and unpriced entries cleanly across multiple pairs and currencies', () => {
    const ledger = computeLedger(
      multi({
        purchases: [
          purchase({ id: 'ana-sg', owner_id: ANA, gym_id: G1, pass_count: 10, total_price_cents: 10000 }),
          purchase({ id: 'ben-sg', owner_id: BEN, gym_id: G1, pass_count: 10, total_price_cents: null }),
          purchase({ id: 'ana-my', owner_id: ANA, gym_id: KL, pass_count: 10, total_price_cents: 20000 }),
          purchase({ id: 'cho-my', owner_id: CHO, gym_id: KL, pass_count: 10, total_price_cents: null }),
        ],
        uses: [
          use({ id: 'u1', owner_id: ANA, used_by_id: BEN, gym_id: G1, pass_count: 1 }),
          use({ id: 'u2', owner_id: BEN, used_by_id: ANA, gym_id: G1, pass_count: 2 }),
          use({ id: 'u3', owner_id: ANA, used_by_id: CHO, gym_id: KL, pass_count: 1 }),
          use({ id: 'u4', owner_id: CHO, used_by_id: BEN, gym_id: KL, pass_count: 3 }),
        ],
      }),
      TODAY,
    );
    const find = (a: string, b: string, currency: string) =>
      ledger.debts.find(
        (d) => d.currency === currency && ((d.debtorId === a && d.creditorId === b) || (d.debtorId === b && d.creditorId === a)),
      );
    expect(find(ANA, BEN, 'SGD')).toMatchObject({
      debtorId: BEN,
      creditorId: ANA,
      amountCents: 1000,
      lines: [{ debtorId: BEN, creditorId: ANA, gymId: G1, currency: 'SGD', passCount: 1 }],
      unpriced: [{ debtorId: ANA, creditorId: BEN, gymId: G1, currency: 'SGD', purchaseId: 'ben-sg', passCount: 2 }],
    });
    expect(find(ANA, CHO, 'MYR')).toMatchObject({
      debtorId: CHO,
      creditorId: ANA,
      amountCents: 2000,
      lines: [{ debtorId: CHO, creditorId: ANA, gymId: KL, currency: 'MYR', passCount: 1 }],
      unpriced: [],
    });
    expect(find(BEN, CHO, 'MYR')).toMatchObject({
      debtorId: BEN,
      creditorId: CHO,
      amountCents: 0,
      lines: [],
      unpriced: [{ debtorId: BEN, creditorId: CHO, gymId: KL, currency: 'MYR', purchaseId: 'cho-my', passCount: 3 }],
    });
  });

  it('orders a new previewed use after existing uses on the same day', () => {
    const data = rows({
      purchases: [
        purchase({ id: 'soon', pass_count: 1, total_price_cents: 1000, expires_on: '2030-06-01' }),
        purchase({ id: 'later', pass_count: 1, total_price_cents: 2500, expires_on: '2030-12-01' }),
      ],
      uses: [use({ id: 'existing', used_on: '2030-03-01', used_by_id: ANA, pass_count: 1, created_at: '2030-03-01T23:59:59Z' })],
    });
    // Existing use draws from 'soon' (1000); new previewed use on the same day draws from 'later' (2500).
    expect(previewUse(data, { gym_id: G1, owner_id: ANA, used_by_id: BEN, used_on: '2030-03-01', pass_count: 1 }, TODAY)).toMatchObject({
      ok: true,
      costCents: 2500,
    });
  });
});

