import { gymCurrency, type GroupData } from '../core/ledger';
import { buildPlan, type SessionStatus } from './calendar';
import { amountToPlain } from './money';
import { resolveZone } from './timezones';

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
      cells: ['use', u.used_on, name(gym, u.gym_id), name(outlet, u.outlet_id), u.owner_id === null ? OUTSIDE_LABEL : name(member, u.owner_id), u.used_by_id === null ? OUTSIDE_LABEL : name(member, u.used_by_id), u.owner_id === null ? null : u.pass_count, null, null, null, null, null, currencyAt(u.gym_id), u.note ?? null],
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

const STATUS_WORDS: Record<SessionStatus, string> = { planned: 'planned', climbed: 'climbed', 'not-logged': 'not logged' };

/**
 * Every planned session, as its own CSV: a row per session, oldest first,
 * with who answered and what was logged from it.
 *
 * - `date`, `start_time` and `end_time` are the wall-clock date and times at
 *   the place, and `time_zone` is that place's zone (the gym's, the one-time
 *   place's, or the group's). A blank `start_time` means "time to be decided".
 * - `gym` and `outlet` are filled for a gym session, `place` for a one-time
 *   place; never both.
 * - `status` is the same as the app shows: planned, climbed or not logged.
 * - `going`, `interested` and `cant_go` list names separated by "; ". People
 *   who have not answered appear in none of them.
 * - `climbed` lists who logged a use under the session and how many passes,
 *   e.g. "Ana (2); Ben (1)", and `passes_logged` is their total. Both are
 *   blank for a one-time place, which can have no uses.
 */
export function buildSessionsCsv(data: GroupData, today: string): string {
  const member = new Map(data.members.map((m) => [m.id, m.name]));
  const gym = new Map(data.gyms.map((g) => [g.id, g]));
  const outlet = new Map(data.outlets.map((o) => [o.id, o.name]));
  const who = (ids: readonly string[]) => ids.map((id) => member.get(id) ?? '').filter(Boolean).join('; ') || null;
  const groupZone = data.group.time_zone;

  const header = ['date', 'start_time', 'end_time', 'time_zone', 'gym', 'outlet', 'place', 'status', 'going', 'interested', 'cant_go', 'climbed', 'passes_logged', 'note', 'planned_by'];
  const plan = buildPlan({ uses: data.uses, sessions: data.sessions, attendees: data.session_attendees, today });
  const rows: (string | number | null)[][] = [];

  // buildPlan already orders the sessions within a day; the days are sorted here.
  for (const date of [...plan.keys()].sort()) {
    for (const item of plan.get(date)!.sessions) {
      const s = item.session;
      const atGym = s.gym_id !== null;
      const zone = atGym ? resolveZone(gym.get(s.gym_id!)?.time_zone, groupZone) : resolveZone(s.time_zone, groupZone);
      const climbed = item.climbers.map((c) => `${c.memberId === null ? OUTSIDE_LABEL : (member.get(c.memberId) ?? '')} (${c.passes === 0 ? 'outside pass' : c.passes})`).join('; ');
      const passes = item.climbers.reduce((sum, c) => sum + c.passes, 0);
      rows.push([
        s.session_date,
        s.start_time,
        s.end_time,
        zone,
        atGym ? (gym.get(s.gym_id!)?.name ?? '') : null,
        atGym && s.outlet_id ? (outlet.get(s.outlet_id) ?? '') : null,
        atGym ? null : s.place_name,
        STATUS_WORDS[item.status],
        who(item.going),
        who(item.interested),
        who(item.declined),
        climbed || null,
        atGym && passes > 0 ? passes : null,
        s.note,
        s.created_by ? (member.get(s.created_by) ?? null) : null,
      ]);
    }
  }

  return [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
