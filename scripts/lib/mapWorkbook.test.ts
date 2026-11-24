import { describe, expect, it } from 'vitest';
import { balanceFor, computeLedger } from '../../src/core/ledger';
import { createLocalAdapter } from '../../src/data/localAdapter';
import { applyImport } from './applyImport';
import { checkBalances, formatBalances } from './balanceReport';
import { GYM_SHEETS, mapWorkbook, type Cell, type Sheets } from './mapWorkbook';

// A made-up workbook in the same layout as the real one. Names and numbers
// here are invented.
const TRACKING_HEADER: Cell[] = ['Date', 'Owner', 'Outlet', 'Add/Minus', '# Pass'];
const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));

function refSheet(): Cell[][] {
  const header: Cell[] = ['BFF_Promo', 'Original Total', 'Current Total', null, null, null, null, null, 'Owner'];
  for (const { outletHeader } of GYM_SHEETS) header.push(outletHeader);
  //                 A      B   C   D     E     F     G     H     I       J(BFF)   K(BP)    L      M(BM)
  return [
    header,
    ['Ana', 20, 18, null, null, null, null, null, 'Ana', 'North', 'Shared', null, 'Shared'],
    ['Ben', 30, 30, null, null, null, null, null, 'Ben', 'South', null, null, 'Quay'],
    [null, null, null, null, null, null, null, null, 'Cho', null, null, null, null],
    [],
    // A totals table lower down that reaches into the Owner and outlet columns (I, J).
    ['All Passes', 'BFF', 'BP', 'BM', null, null, null, null, 'Outpost', 'Groundup'],
    ['Ana', 18, 0, 0, null, null, null, null, 0, 0],
    ['Ben', 29, 4, 0, null, null, null, null, 0, 0],
    ['Cho', 0, 0, 3, null, null, null, null, 0, 0],
  ];
}

function workbook(overrides: Sheets = {}): Sheets {
  const sheets: Sheets = { Ref: refSheet() };
  for (const { sheet } of GYM_SHEETS) sheets[sheet] = [TRACKING_HEADER];
  sheets['BFF_Tracking'] = [
    TRACKING_HEADER,
    [utc(2030, 3, 5), 'Ana', 'North', 'Minus', 1],
    [utc(2030, 2, 20), 'Ben', 'South', 'Minus', 1],
    [utc(2030, 4, 1), 'Ana', 'South', 'Minus', 1],
  ];
  sheets['BP_Tracking'] = [
    TRACKING_HEADER,
    [utc(2030, 5, 1), 'Ben', 'Shared', 'Add', 6],
    [utc(2030, 5, 1), 'Ben', 'Shared', 'Minus', 2],
  ];
  sheets['BM_Tracking'] = [
    TRACKING_HEADER,
    [utc(2030, 6, 1), 'Cho', 'Quay', 'Add', 5],
    [null, null, null, null, null],
    [utc(2030, 6, 9), 'Cho', 'Shared', 'Minus', 2],
  ];
  return { ...sheets, ...overrides };
}

describe('mapWorkbook', () => {
  it('reads members from the Owner column of Ref', () => {
    expect(mapWorkbook(workbook()).members).toEqual(['Ana', 'Ben', 'Cho']);
  });

  it('creates all nine gyms with the outlets listed under each', () => {
    const plan = mapWorkbook(workbook());
    expect(plan.gyms.map((g) => g.name)).toEqual(['BFF', 'BP', 'fitbloc', 'BM', 'B+', 'Climba', 'CC', 'Outpost', 'Groundup']);
    expect(plan.gyms.find((g) => g.name === 'BFF')!.outlets).toEqual(['North', 'South']);
    expect(plan.gyms.find((g) => g.name === 'fitbloc')!.outlets).toEqual([]);
    // The same outlet name under two gyms stays two separate outlets.
    expect(plan.gyms.find((g) => g.name === 'BP')!.outlets).toEqual(['Shared']);
    expect(plan.gyms.find((g) => g.name === 'BM')!.outlets).toEqual(['Shared', 'Quay']);
  });

  it('maps the Bplus_Tracking sheet to the gym called B+', () => {
    const plan = mapWorkbook(workbook({ Bplus_Tracking: [TRACKING_HEADER, [utc(2030, 7, 1), 'Ana', null, 'Add', 4]] }));
    expect(plan.purchases.find((p) => p.gym === 'B+')).toEqual({
      gym: 'B+',
      outlet: null,
      owner: 'Ana',
      date: '2030-07-01',
      passCount: 4,
      totalPriceCents: null,
    });
  });

  it('turns Add rows into purchases with no price', () => {
    const plan = mapWorkbook(workbook());
    expect(plan.purchases.filter((p) => p.gym !== 'BFF')).toEqual([
      { gym: 'BP', outlet: 'Shared', owner: 'Ben', date: '2030-05-01', passCount: 6, totalPriceCents: null },
      { gym: 'BM', outlet: 'Quay', owner: 'Cho', date: '2030-06-01', passCount: 5, totalPriceCents: null },
    ]);
  });

  it('turns Minus rows into uses, in sheet order, skipping blank rows', () => {
    const plan = mapWorkbook(workbook());
    expect(plan.uses).toEqual([
      { gym: 'BFF', outlet: 'North', owner: 'Ana', date: '2030-03-05', passCount: 1 },
      { gym: 'BFF', outlet: 'South', owner: 'Ben', date: '2030-02-20', passCount: 1 },
      { gym: 'BFF', outlet: 'South', owner: 'Ana', date: '2030-04-01', passCount: 1 },
      { gym: 'BP', outlet: 'Shared', owner: 'Ben', date: '2030-05-01', passCount: 2 },
      { gym: 'BM', outlet: 'Shared', owner: 'Cho', date: '2030-06-09', passCount: 2 },
    ]);
  });

  it('imports the opening balance as priced purchases dated at the earliest row of that sheet', () => {
    const plan = mapWorkbook(workbook());
    expect(plan.purchases.filter((p) => p.gym === 'BFF')).toEqual([
      { gym: 'BFF', outlet: null, owner: 'Ana', date: '2030-02-20', passCount: 20, totalPriceCents: 34900 },
      { gym: 'BFF', outlet: null, owner: 'Ben', date: '2030-02-20', passCount: 30, totalPriceCents: 52350 },
    ]);
  });

  it('does not mistake the totals table further down Ref for members or outlets', () => {
    const plan = mapWorkbook(workbook());
    expect(plan.members).not.toContain('Outpost');
    expect(plan.gyms.flatMap((g) => g.outlets)).toEqual(['North', 'South', 'Shared', 'Shared', 'Quay']);
    expect(plan.warnings).toEqual([]);
  });

  it('reads the spreadsheet totals for checking', () => {
    const plan = mapWorkbook(workbook());
    expect(plan.expectedBalances).toHaveLength(15);
    expect(plan.expectedBalances).toContainEqual({ member: 'Ben', gym: 'BP', remaining: 4 });
    expect(plan.expectedBalances).toContainEqual({ member: 'Cho', gym: 'BM', remaining: 3 });
  });

  it('accepts dates as text, as Excel day numbers, and Add/Minus in any case', () => {
    const plan = mapWorkbook(
      workbook({
        CC_Tracking: [
          TRACKING_HEADER,
          ['2030-08-01', 'ana', 'X', ' add ', '3'],
          [47696, 'Ana', 'X', 'MINUS', 1], // Excel serial for 2030-08-01
        ],
      }),
    );
    expect(plan.purchases.at(-1)).toMatchObject({ gym: 'CC', owner: 'Ana', date: '2030-08-01', passCount: 3 });
    expect(plan.uses.at(-1)).toMatchObject({ gym: 'CC', owner: 'Ana', date: '2030-08-01', passCount: 1 });
  });

  it('adds outlets and owners that Ref does not list, with a warning', () => {
    const plan = mapWorkbook(workbook({ CC_Tracking: [TRACKING_HEADER, [utc(2030, 8, 1), 'Dee', 'Pop-up', 'Add', 2]] }));
    expect(plan.members).toContain('Dee');
    expect(plan.gyms.find((g) => g.name === 'CC')!.outlets).toEqual(['Pop-up']);
    expect(plan.warnings.join('\n')).toMatch(/owner "Dee" is not listed/);
    expect(plan.warnings.join('\n')).toMatch(/outlet "Pop-up" is not listed in Ref for CC/);
  });

  it('warns about a missing tracking sheet instead of failing', () => {
    const sheets = workbook();
    delete sheets['Groundup_Tracking'];
    expect(mapWorkbook(sheets).warnings).toContain('Sheet "Groundup_Tracking" is missing; nothing imported for Groundup');
  });

  it('stops with the sheet and row number when a row cannot be understood', () => {
    const bad = (row: Cell[]) => () => mapWorkbook(workbook({ CC_Tracking: [TRACKING_HEADER, row] }));
    expect(bad([null, 'Ana', 'X', 'Add', 1])).toThrow('CC_Tracking row 2: the date is missing or not a date');
    expect(bad([utc(2030, 1, 1), 'Ana', 'X', 'Add', 0])).toThrow(/CC_Tracking row 2: "# Pass"/);
    expect(bad([utc(2030, 1, 1), 'Ana', 'X', 'Add', 1.5])).toThrow(/"# Pass"/);
    expect(bad([utc(2030, 1, 1), 'Ana', 'X', 'Swap', 1])).toThrow(/"Add\/Minus" must be Add or Minus/);
    expect(bad([utc(2030, 1, 1), null, 'X', 'Add', 1])).toThrow(/owner is missing/);
  });

  it('needs the Ref sheet', () => {
    expect(() => mapWorkbook({})).toThrow('The workbook has no "Ref" sheet');
  });
});

describe('applyImport', () => {
  async function imported() {
    const api = createLocalAdapter();
    const group = await api.createGroup('Synthetic', ['Ana']);
    const plan = mapWorkbook(workbook());
    const result = await applyImport(api, group.share_token, plan);
    return { api, token: group.share_token, plan, result, data: await api.getGroupData(group.share_token) };
  }

  it('creates what is missing and reuses what exists', async () => {
    const { result, data } = await imported();
    expect(result).toEqual({ membersAdded: 2, gymsAdded: 9, outletsAdded: 5, purchasesAdded: 4, usesAdded: 5 });
    expect(data.members.map((m) => m.name)).toEqual(['Ana', 'Ben', 'Cho']);
    expect(data.gyms.every((g) => g.default_validity_days === null)).toBe(true);
  });

  it('imports uses as used by the owner, and purchases with no expiry', async () => {
    const { data } = await imported();
    expect(data.uses.every((u) => u.used_by_id === u.owner_id)).toBe(true);
    expect(data.purchases.every((p) => p.expires_on === null)).toBe(true);
    const bm = data.gyms.find((g) => g.name === 'BM')!;
    const use = data.uses.find((u) => u.gym_id === bm.id)!;
    // "Shared" exists under BP and BM; the use must point at BM's one.
    expect(data.outlets.find((o) => o.id === use.outlet_id)).toMatchObject({ name: 'Shared', gym_id: bm.id });
  });

  it('produces balances that match the spreadsheet totals, with nobody owing anything', async () => {
    const { data, plan } = await imported();
    const check = checkBalances(data, plan.expectedBalances, '2030-12-31');
    expect(check.mismatches).toEqual([]);
    expect(check.shortfalls).toBe(0);
    expect(formatBalances(check.computed)).toBe('  Ana: BFF 18\n  Ben: BFF 29, BP 4\n  Cho: BM 3');

    const ledger = computeLedger(data, '2030-12-31');
    expect(ledger.debts).toEqual([]);
    const ana = data.members.find((m) => m.name === 'Ana')!;
    const bff = data.gyms.find((g) => g.name === 'BFF')!;
    expect(balanceFor(ledger, ana.id, bff.id)).toMatchObject({ remaining: 18, purchasedTotal: 20 });
  });

  it('reports where the app and the spreadsheet disagree', async () => {
    const { data, plan } = await imported();
    const wrong = plan.expectedBalances.map((e) => (e.member === 'Cho' && e.gym === 'BM' ? { ...e, remaining: 9 } : e));
    expect(checkBalances(data, wrong, '2030-12-31').mismatches).toEqual([{ member: 'Cho', gym: 'BM', expected: 9, computed: 3 }]);
  });

  it('refuses to import twice into the same group unless forced', async () => {
    const { api, token, plan } = await imported();
    await expect(applyImport(api, token, plan)).rejects.toThrow(/already has 4 purchases and 5 uses/);
    const again = await applyImport(api, token, plan, { force: true });
    expect(again).toMatchObject({ membersAdded: 0, gymsAdded: 0, outletsAdded: 0, purchasesAdded: 4 });
  });
});
