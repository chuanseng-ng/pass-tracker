/**
 * One-off import of the old tracking spreadsheet into an existing group.
 *
 *   npm run import:xlsx -- <path/to/workbook.xlsx> <group token or share link> [--force] [--dry-run]
 *
 * Where it writes is decided by the environment:
 *   SUPABASE_URL + SUPABASE_ANON_KEY   through the Supabase API (local stack or hosted project)
 *   DATABASE_URL                       straight to Postgres (plain local database, no Supabase API)
 *
 * Either way it goes through the same token-checked functions the app uses.
 * The workbook itself is private: keep it outside the repository.
 */
import { createClient } from '@supabase/supabase-js';
import type { RpcCaller } from '../src/data/api';
import { createRpcAdapter } from '../src/data/rpcAdapter';
import { applyImport } from './lib/applyImport';
import { checkBalances, formatBalances } from './lib/balanceReport';
import { mapWorkbook } from './lib/mapWorkbook';
import { createPgRpc } from './lib/pgRpc';
import { readWorkbook } from './lib/readWorkbook';

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  const flags = new Set(args.filter((a) => a.startsWith('--')));
  const [path, target] = args.filter((a) => !a.startsWith('--'));
  const dryRun = flags.has('--dry-run');
  if (!path || (!target && !dryRun)) {
    console.error('Usage: npm run import:xlsx -- <workbook.xlsx> <group token or share link> [--force] [--dry-run]');
    return 2;
  }

  const plan = mapWorkbook(await readWorkbook(path));
  console.log(
    `Read ${plan.members.length} members, ${plan.gyms.length} gyms, ` +
      `${plan.purchases.length} purchases and ${plan.uses.length} uses from the workbook.`,
  );
  for (const warning of plan.warnings) console.warn(`Warning: ${warning}`);
  if (dryRun) {
    console.log('Dry run: nothing was written.');
    return 0;
  }

  // Accept either the bare token or a pasted share link (…/g/<token>).
  const token = /\/g\/([^/?#]+)/.exec(target)?.[1] ?? target;

  let rpc: RpcCaller;
  let close = async () => {};
  const { SUPABASE_URL, SUPABASE_ANON_KEY, DATABASE_URL } = process.env;
  if (SUPABASE_URL && SUPABASE_ANON_KEY) {
    const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    rpc = async (fn, fnArgs) => {
      const { data, error } = await client.rpc(fn, fnArgs);
      if (error) throw new Error(error.message);
      return data;
    };
  } else if (DATABASE_URL) {
    const direct = createPgRpc(DATABASE_URL);
    rpc = direct.rpc;
    close = direct.end;
  } else {
    console.error('Set SUPABASE_URL and SUPABASE_ANON_KEY, or DATABASE_URL, to say where to import to.');
    return 2;
  }

  try {
    const api = createRpcAdapter(rpc);
    const result = await applyImport(api, token, plan, { force: flags.has('--force') });
    console.log(
      `Imported ${result.purchasesAdded} purchases and ${result.usesAdded} uses ` +
        `(added ${result.membersAdded} members, ${result.gymsAdded} gyms, ${result.outletsAdded} outlets).`,
    );

    const today = new Date().toISOString().slice(0, 10);
    const check = checkBalances(await api.getGroupData(token), plan.expectedBalances, today);
    console.log(`Remaining passes as the app computes them:\n${formatBalances(check.computed)}`);
    if (check.shortfalls > 0) console.warn(`Warning: ${check.shortfalls} uses exceed the passes available on their date.`);
    if (plan.expectedBalances.length === 0) {
      console.warn('The workbook has no "All Passes" table, so the balances could not be checked against it.');
    } else if (check.mismatches.length === 0) {
      console.log(`These match the spreadsheet's "All Passes" table (${plan.expectedBalances.length} figures checked).`);
    } else {
      console.error('These do NOT match the spreadsheet:');
      for (const m of check.mismatches) {
        console.error(`  ${m.member} at ${m.gym}: spreadsheet ${m.expected}, app ${m.computed}`);
      }
      return 1;
    }
    return 0;
  } finally {
    await close();
  }
}

main().then(
  (code) => process.exit(code),
  (error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
