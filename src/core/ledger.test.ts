import { describe, expect, it } from 'vitest';
import {
  addDays,
  balanceFor,
  computeLedger,
  daysBetween,
  isExpiredOn,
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
    expect(balanceFor(ledger, ANA, G1)).toMatchObject({ remaining: 7, purchasedTotal: 10 });
    expect(balanceFor(ledger, ANA, G2)).toMatchObject({ remaining: 5, purchasedTotal: 5 });
    expect(balanceFor(ledger, BEN, G1)).toMatchObject({ remaining: 7, purchasedTotal: 8 });
    expect(balanceFor(ledger, BEN, G2)).toMatchObject({ remaining: 0, purchasedTotal: 0 });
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

describe('expiry', () => {
  it('drops expired leftovers from the balance and charges nobody', () => {
    const ledger = computeLedger(
      rows({
        purchases: [purchase({ id: 'p1', expires_on: '2030-05-31', pass_count: 10 })],
        uses: [use({ id: 'u1', pass_count: 4 })],
      }),
      TODAY,
    );
    expect(balanceFor(ledger, ANA, G1)).toMatchObject({ remaining: 0, lost: 6, purchasedTotal: 10, nextExpiry: null });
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
        amountCents: 3490,
        lines: [{ debtorId: BEN, creditorId: ANA, gymId: G1, passCount: 2, unitPriceCents: 1745 }],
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
      { debtorId: BEN, creditorId: ANA, gymId: G1, passCount: 3, unitPriceCents: 1000 / 3 },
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
        amountCents: 0,
        lines: [],
        repaidByDebtorCents: 0,
        repaidByCreditorCents: 0,
        unpriced: [{ debtorId: BEN, creditorId: ANA, gymId: G1, purchaseId: 'p1', passCount: 3 }],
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
      { debtorId: BEN, creditorId: ANA, gymId: G1, purchaseId: 'unpriced', passCount: 2 },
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
    expect(memberSummary(ledger, ANA)).toEqual({
      owedToMeCents: 2000,
      owedToMeFrom: [BEN],
      iOweCents: 4000,
      iOweTo: [CHO],
      unpricedOwedToMe: 0,
      unpricedIOwe: 1,
    });
    expect(memberSummary(ledger, CHO)).toMatchObject({ owedToMeCents: 4000, iOweCents: 0, unpricedOwedToMe: 1 });
    expect(memberSummary(ledger, 'nobody')).toMatchObject({ owedToMeCents: 0, iOweCents: 0 });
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
