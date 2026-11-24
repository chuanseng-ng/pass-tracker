/**
 * Turns the old tracking spreadsheet into a plan of rows to create.
 *
 * This file is pure (no file or database access) so the mapping can be unit
 * tested with made-up sheets. Reading the .xlsx is in readWorkbook.ts and
 * writing the plan to a group is in applyImport.ts.
 */

export type Cell = string | number | Date | null;
/** Sheet name -> rows -> cells, as plain values (row 1 is index 0). */
export type Sheets = Record<string, Cell[][]>;

export interface PlannedPurchase {
  gym: string;
  outlet: string | null;
  owner: string;
  date: string;
  passCount: number;
  totalPriceCents: number | null;
}

export interface PlannedUse {
  gym: string;
  outlet: string | null;
  owner: string;
  date: string;
  passCount: number;
}

export interface ImportPlan {
  members: string[];
  gyms: { name: string; outlets: string[] }[];
  purchases: PlannedPurchase[];
  uses: PlannedUse[];
  /** The spreadsheet's own "All Passes" table, used only to check the import. */
  expectedBalances: { member: string; gym: string; remaining: number }[];
  warnings: string[];
}

/** Gym name, its tracking sheet, and the header of its outlet column in `Ref`. */
export const GYM_SHEETS = [
  { gym: 'BFF', sheet: 'BFF_Tracking', outletHeader: 'BFF Outlet' },
  { gym: 'BP', sheet: 'BP_Tracking', outletHeader: 'BP Outlet' },
  { gym: 'fitbloc', sheet: 'fitbloc_Tracking', outletHeader: 'fitbloc Outlet' },
  { gym: 'BM', sheet: 'BM_Tracking', outletHeader: 'BM Outlet' },
  { gym: 'B+', sheet: 'Bplus_Tracking', outletHeader: 'B+ Outlet' },
  { gym: 'Climba', sheet: 'Climba_Tracking', outletHeader: 'Climba Outlet' },
  { gym: 'CC', sheet: 'CC_Tracking', outletHeader: 'CC Outlet' },
  { gym: 'Outpost', sheet: 'Outpost_Tracking', outletHeader: 'Outpost' },
  { gym: 'Groundup', sheet: 'Groundup_Tracking', outletHeader: 'Groundup' },
] as const;

/** The gym whose opening balance sits in Ref!A:B instead of in "Add" rows. */
export const OPENING_BALANCE_GYM = 'BFF';
/** Price per pass of that opening balance: S$17.45. */
export const OPENING_BALANCE_UNIT_CENTS = 1745;

const text = (cell: Cell | undefined): string => (cell === null || cell === undefined ? '' : String(cell).trim());

function toISODate(cell: Cell | undefined): string | null {
  if (cell instanceof Date) return Number.isNaN(cell.getTime()) ? null : cell.toISOString().slice(0, 10);
  // Excel serial day number (days since 1899-12-30)
  if (typeof cell === 'number' && cell > 0) return new Date(Math.round((cell - 25569) * 86_400_000)).toISOString().slice(0, 10);
  if (typeof cell === 'string') {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(cell.trim());
    if (match) return `${match[1]}-${match[2]}-${match[3]}`;
  }
  return null;
}

function toCount(cell: Cell | undefined): number | null {
  const n = typeof cell === 'number' ? cell : Number(text(cell));
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * A list in one column: from `fromRow` down to the first blank cell. Stopping
 * at the blank matters, because other tables sit lower down in the same
 * columns of `Ref`.
 */
function columnValues(rows: Cell[][], column: number, fromRow: number): string[] {
  const values: string[] = [];
  for (let r = fromRow; r < rows.length; r++) {
    const value = text(rows[r]?.[column]);
    if (!value) break;
    values.push(value);
  }
  return values;
}

export function mapWorkbook(sheets: Sheets): ImportPlan {
  const ref = sheets['Ref'];
  if (!ref) throw new Error('The workbook has no "Ref" sheet');
  const header = (ref[0] ?? []).map(text);
  const warnings: string[] = [];

  // Members: the "Owner" column of Ref (column I).
  const ownerColumn = header.indexOf('Owner') >= 0 ? header.indexOf('Owner') : 8;
  const members = [...new Set(columnValues(ref, ownerColumn, 1))];
  if (members.length === 0) throw new Error('No members found in Ref (expected an "Owner" column)');
  const memberByLower = new Map(members.map((m) => [m.toLowerCase(), m]));

  // Gyms and their outlets: one Ref column per gym (columns J to R).
  const gyms = GYM_SHEETS.map(({ gym, outletHeader }) => {
    const column = header.indexOf(outletHeader);
    if (column < 0) warnings.push(`Ref has no "${outletHeader}" column; ${gym} starts with no outlets`);
    return { name: gym, outlets: column < 0 ? [] : [...new Set(columnValues(ref, column, 1))] };
  });

  // Tracking sheets: "Add" rows are purchases, "Minus" rows are uses by the owner.
  const purchases: PlannedPurchase[] = [];
  const uses: PlannedUse[] = [];
  const earliestDate = new Map<string, string>();

  for (const { gym, sheet } of GYM_SHEETS) {
    const rows = sheets[sheet];
    if (!rows) {
      warnings.push(`Sheet "${sheet}" is missing; nothing imported for ${gym}`);
      continue;
    }
    const outlets = gyms.find((g) => g.name === gym)!.outlets;
    for (let r = 1; r < rows.length; r++) {
      const [dateCell, ownerCell, outletCell, kindCell, countCell] = rows[r] ?? [];
      if ([dateCell, ownerCell, outletCell, kindCell, countCell].every((c) => text(c) === '')) continue;
      const where = `${sheet} row ${r + 1}`;

      const date = toISODate(dateCell);
      if (!date) throw new Error(`${where}: the date is missing or not a date`);
      const passCount = toCount(countCell);
      if (!passCount) throw new Error(`${where}: "# Pass" must be a whole number above zero`);
      const kind = text(kindCell).toLowerCase();
      if (kind !== 'add' && kind !== 'minus') throw new Error(`${where}: "Add/Minus" must be Add or Minus`);
      const ownerText = text(ownerCell);
      if (!ownerText) throw new Error(`${where}: the owner is missing`);

      let owner = memberByLower.get(ownerText.toLowerCase());
      if (!owner) {
        owner = ownerText;
        members.push(owner);
        memberByLower.set(owner.toLowerCase(), owner);
        warnings.push(`${where}: owner "${owner}" is not listed in Ref; added as a member`);
      }

      let outlet: string | null = text(outletCell) || null;
      if (outlet) {
        const known = outlets.find((o) => o.toLowerCase() === outlet!.toLowerCase());
        if (known) outlet = known;
        else {
          outlets.push(outlet);
          warnings.push(`${where}: outlet "${outlet}" is not listed in Ref for ${gym}; added`);
        }
      }

      if (!earliestDate.has(gym) || date < earliestDate.get(gym)!) earliestDate.set(gym, date);
      if (kind === 'add') purchases.push({ gym, outlet, owner, date, passCount, totalPriceCents: null });
      else uses.push({ gym, outlet, owner, date, passCount });
    }
  }

  // Opening balance: names in Ref column A from row 2 until the first blank,
  // counts in column B. The purchase date is not recorded, so the earliest
  // date in that gym's sheet is used.
  const opening: PlannedPurchase[] = [];
  for (let r = 1; r < ref.length && text(ref[r]?.[0]) !== ''; r++) {
    const name = text(ref[r][0]);
    const owner = memberByLower.get(name.toLowerCase());
    const passCount = toCount(ref[r][1]);
    if (!owner || !passCount) throw new Error(`Ref row ${r + 1}: expected a member name and an opening pass count`);
    opening.push({
      gym: OPENING_BALANCE_GYM,
      outlet: null,
      owner,
      date: '',
      passCount,
      totalPriceCents: passCount * OPENING_BALANCE_UNIT_CENTS,
    });
  }
  if (opening.length > 0) {
    const date = earliestDate.get(OPENING_BALANCE_GYM);
    if (!date) throw new Error(`Cannot date the ${OPENING_BALANCE_GYM} opening balance: its sheet has no rows`);
    for (const p of opening) p.date = date;
  }

  // The spreadsheet's own totals ("All Passes" block in Ref), for checking.
  const expectedBalances: ImportPlan['expectedBalances'] = [];
  const totalsRow = ref.findIndex((row) => text(row?.[0]) === 'All Passes');
  if (totalsRow >= 0) {
    const gymNames = ref[totalsRow].map(text);
    for (let r = totalsRow + 1; r < ref.length && text(ref[r]?.[0]) !== ''; r++) {
      for (let c = 1; c < gymNames.length; c++) {
        if (!gymNames[c]) continue;
        const remaining = Number(ref[r][c] ?? 0);
        if (!Number.isFinite(remaining)) throw new Error(`Ref row ${r + 1}: "${gymNames[c]}" total is not a number`);
        expectedBalances.push({ member: text(ref[r][0]), gym: gymNames[c], remaining });
      }
    }
  }

  return { members, gyms, purchases: [...opening, ...purchases], uses, expectedBalances, warnings };
}
