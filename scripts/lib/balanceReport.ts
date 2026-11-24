import { balanceFor, computeLedger, type GroupData } from '../../src/core/ledger';
import type { ImportPlan } from './mapWorkbook';

export interface BalanceCheck {
  /** Remaining passes per member per gym, as the app computes them. */
  computed: { member: string; gym: string; remaining: number }[];
  /** Places where the app and the spreadsheet's own totals disagree. */
  mismatches: { member: string; gym: string; expected: number; computed: number }[];
  shortfalls: number;
}

/** Compares the app's computed balances with the spreadsheet's own totals. */
export function checkBalances(data: GroupData, expected: ImportPlan['expectedBalances'], today: string): BalanceCheck {
  const ledger = computeLedger(data, today);
  const computed = data.members.flatMap((member) =>
    data.gyms.map((gym) => ({
      member: member.name,
      gym: gym.name,
      remaining: balanceFor(ledger, member.id, gym.id).remaining,
    })),
  );
  const find = (member: string, gym: string) =>
    computed.find((c) => c.member.toLowerCase() === member.toLowerCase() && c.gym.toLowerCase() === gym.toLowerCase());
  const mismatches = expected
    .map((e) => ({ member: e.member, gym: e.gym, expected: e.remaining, computed: find(e.member, e.gym)?.remaining ?? 0 }))
    .filter((m) => m.expected !== m.computed);
  return { computed, mismatches, shortfalls: ledger.shortfalls.length };
}

/** One line per member, e.g. "Ana: Boulder Hall 7, Cliff Lab 5"; non-zero balances only. */
export function formatBalances(computed: BalanceCheck['computed']): string {
  const byMember = new Map<string, string[]>();
  for (const c of computed) {
    if (!byMember.has(c.member)) byMember.set(c.member, []);
    if (c.remaining !== 0) byMember.get(c.member)!.push(`${c.gym} ${c.remaining}`);
  }
  return [...byMember].map(([member, parts]) => `  ${member}: ${parts.join(', ') || 'none'}`).join('\n');
}
