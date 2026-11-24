/**
 * Checks the import against the real spreadsheet, which is NOT in this
 * repository. It runs only when you point it at the file:
 *
 *   PASS_TRACKER_WORKBOOK=/path/to/workbook.xlsx npm test
 *
 * and is skipped otherwise. The expected figures are read from the
 * workbook's own "All Passes" table, so no real data lives in the repo.
 *
 * Set PASS_TRACKER_TEST_DATABASE_URL as well to repeat the import through the
 * real Postgres functions (this leaves one extra test group in that database).
 */
import { describe, expect, it } from 'vitest';
import { applyImport } from '../scripts/lib/applyImport';
import { checkBalances, formatBalances } from '../scripts/lib/balanceReport';
import { mapWorkbook } from '../scripts/lib/mapWorkbook';
import { createPgRpc } from '../scripts/lib/pgRpc';
import { readWorkbook } from '../scripts/lib/readWorkbook';
import type { DataApi } from '../src/data/api';
import { createLocalAdapter } from '../src/data/localAdapter';
import { createRpcAdapter } from '../src/data/rpcAdapter';

const workbookPath = process.env.PASS_TRACKER_WORKBOOK;
const databaseUrl = process.env.PASS_TRACKER_TEST_DATABASE_URL;
const today = new Date().toISOString().slice(0, 10);

async function importAndCheck(api: DataApi, label: string) {
  const plan = mapWorkbook(await readWorkbook(workbookPath!));
  const group = await api.createGroup('Workbook import check', []);
  await applyImport(api, group.share_token, plan);
  const data = await api.getGroupData(group.share_token);
  const check = checkBalances(data, plan.expectedBalances, today);

  console.log(
    `[${label}] ${data.purchases.length} purchases, ${data.uses.length} uses imported; ` +
      `${plan.expectedBalances.length} spreadsheet figures compared; shortfalls: ${check.shortfalls}\n` +
      formatBalances(check.computed),
  );
  expect(plan.expectedBalances.length).toBeGreaterThan(0);
  expect(check.mismatches).toEqual([]);
  expect(check.shortfalls).toBe(0);
}

describe.skipIf(!workbookPath)('real workbook import', () => {
  it('gives the same remaining balances as the spreadsheet (in-memory adapter)', async () => {
    await importAndCheck(createLocalAdapter(), 'in-memory');
  });

  it.skipIf(!databaseUrl)('gives the same remaining balances as the spreadsheet (Postgres functions)', async () => {
    const direct = createPgRpc(databaseUrl!);
    try {
      await importAndCheck(createRpcAdapter(direct.rpc), 'postgres');
    } finally {
      await direct.end();
    }
  }, 60_000);
});
