import { gymCurrency, type GroupData } from '../core/ledger';
import { amountToPlain } from './money';

function cell(value: string | number | null): string {
  if (value === null) return '';
  let text = String(value);
  // Stop spreadsheet apps from treating a name like "=SUM(..)" as a formula.
  if (/^[=+\-@\t\r]/.test(text) && typeof value === 'string') text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** What the used_by column shows for a use by someone who is not a member. */
export const OUTSIDE_LABEL = '(outside the group)';

/** An amount as a plain number in its own currency: "174.50", or "15000" for a currency without cents. */
const amount = (minor: number | null, currency: string): string | null => (minor === null ? null : amountToPlain(minor, currency));

/**
 * Everything the group has entered, as one CSV: a row per purchase, use and
 * repayment, oldest first. Blank cells mean "not applicable" or "not set".
 * The `currency` column is the currency of that row: its gym's for a purchase
 * or a use, and the one that was paid for a repayment. Nothing is converted.
 */
export function buildCsv(data: GroupData): string {
  const member = new Map(data.members.map((m) => [m.id, m.name]));
  const gym = new Map(data.gyms.map((g) => [g.id, g.name]));
  const outlet = new Map(data.outlets.map((o) => [o.id, o.name]));
  const name = (map: Map<string, string>, id: string | null) => (id ? (map.get(id) ?? '') : null);
  const main = data.group.currency;
  const gymsById = new Map(data.gyms.map((g) => [g.id, g]));
  const currencyAt = (gymId: string) => gymCurrency(gymsById.get(gymId), main);

  const header = ['type', 'date', 'gym', 'outlet', 'pass_owner', 'used_by', 'passes', 'total_price', 'expires_on', 'paid_from', 'paid_to', 'amount', 'currency', 'comment'];
  const rows: { date: string; created: string; cells: (string | number | null)[] }[] = [];

  for (const p of data.purchases) {
    const currency = currencyAt(p.gym_id);
    rows.push({
      date: p.purchased_on,
      created: p.created_at,
      cells: ['purchase', p.purchased_on, name(gym, p.gym_id), name(outlet, p.outlet_id), name(member, p.owner_id), null, p.pass_count, amount(p.total_price_cents, currency), p.expires_on, null, null, null, currency, null],
    });
  }
  for (const u of data.uses) {
    rows.push({
      date: u.used_on,
      created: u.created_at,
      cells: ['use', u.used_on, name(gym, u.gym_id), name(outlet, u.outlet_id), name(member, u.owner_id), u.used_by_id === null ? OUTSIDE_LABEL : name(member, u.used_by_id), u.pass_count, null, null, null, null, null, currencyAt(u.gym_id), u.note ?? null],
    });
  }
  for (const r of data.repayments) {
    const currency = r.currency || main;
    rows.push({
      date: r.paid_on,
      created: r.created_at,
      cells: ['repayment', r.paid_on, null, null, null, null, null, null, null, name(member, r.from_member_id), name(member, r.to_member_id), amount(r.amount_cents, currency), currency, null],
    });
  }
  rows.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.created < b.created ? -1 : 1));

  return [header, ...rows.map((r) => r.cells)].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
