import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { gymStyle } from '../components/PunchCard';
import { Chevron, Screen, Stamp } from '../components/ui';
import { formatDate, formatDayMonth, monthLabel, plural } from '../lib/dates';
import { gymCurrency } from '../core/ledger';
import { formatMoney } from '../lib/money';
import { useGroup } from '../state/GroupContext';

type Kind = 'all' | 'use' | 'purchase' | 'commented';

interface Entry {
  kind: 'use' | 'purchase';
  /** The comment on a use, if it has one. */
  note?: string;
  id: string;
  gymId: string;
  /** Stamped labels under a purchase that is missing its price or expiry. */
  stamps?: string[];
  date: string;
  createdAt: string;
  title: string;
  detail: string;
  amount: string;
  flagged: boolean;
}

export function History() {
  const { token, data, ledger, memberName, gymName, gymColor, outletName, gym: gymById } = useGroup();
  const [person, setPerson] = useState('');
  const [gym, setGym] = useState('');
  const [kind, setKind] = useState<Kind>('all');
  const base = `/g/${token}`;

  const months = useMemo(() => {
    /** A purchase's price, in its gym's currency. */
    const price = (amount: number, gymId: string) => formatMoney(amount, gymCurrency(gymById(gymId), data.group.currency));
    const place = (gymId: string, outletId: string | null) => [gymName(gymId), outletName(outletId)].filter(Boolean).join(' · ');

    const entries: Entry[] = [];
    if (kind !== 'purchase') {
      for (const u of data.uses) {
        if (gym && u.gym_id !== gym) continue;
        if (person && u.owner_id !== person && u.used_by_id !== person) continue;
        if (kind === 'commented' && !u.note) continue;
        const climber = u.used_by_id === null ? 'someone outside the group' : memberName(u.used_by_id);
        const short = ledger.useResults.get(u.id)?.shortfall ?? 0;
        entries.push({
          kind: 'use',
          id: u.id,
          gymId: u.gym_id,
          date: u.used_on,
          createdAt: u.created_at,
          title: place(u.gym_id, u.outlet_id),
          detail:
            u.owner_id === null
              ? `${formatDayMonth(u.used_on)} · ${climber} on a pass from outside the group`
              : `${formatDayMonth(u.used_on)} · ${memberName(u.owner_id)}'s pass, used by ${climber}` +
                (short > 0 ? ` · ${plural(short, 'pass')} more than were available` : ''),
          // A visit on an outside pass takes nothing from anyone's balance.
          amount: u.owner_id === null ? 'Visit' : `−${u.pass_count}`,
          flagged: short > 0,
          note: u.note || undefined,
        });
      }
    }
    if (kind === 'all' || kind === 'purchase') {
      for (const p of data.purchases) {
        if (gym && p.gym_id !== gym) continue;
        if (person && p.owner_id !== person) continue;
        const noPrice = p.total_price_cents === null;
        const noExpiry = p.expires_on === null;
        // What is missing is said by the stamps under the row. When only one of
        // the two is missing, the same words are not repeated here.
        const state =
          noPrice && noExpiry
            ? 'price and expiry not set'
            : noPrice
              ? `expires ${formatDate(p.expires_on!)}`
              : noExpiry
                ? price(p.total_price_cents!, p.gym_id)
                : `${price(p.total_price_cents!, p.gym_id)} · expires ${formatDate(p.expires_on!)}`;
        entries.push({
          kind: 'purchase',
          id: p.id,
          gymId: p.gym_id,
          date: p.purchased_on,
          createdAt: p.created_at,
          title: place(p.gym_id, p.outlet_id),
          detail: `${formatDayMonth(p.purchased_on)} · paid by ${memberName(p.owner_id)} · ${state}`,
          amount: `+${p.pass_count}`,
          flagged: noPrice || noExpiry,
          stamps: [...(noPrice ? ['PRICE NOT SET'] : []), ...(noExpiry ? ['EXPIRY NOT SET'] : [])],
        });
      }
    }
    entries.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.createdAt < b.createdAt ? 1 : -1));

    const grouped: { label: string; entries: Entry[] }[] = [];
    for (const entry of entries) {
      const label = monthLabel(entry.date);
      if (grouped.at(-1)?.label !== label) grouped.push({ label, entries: [] });
      grouped.at(-1)!.entries.push(entry);
    }
    return grouped;
  }, [data, ledger, gym, person, kind, memberName, gymName, outletName, gymById]);

  const filtered = Boolean(person || gym || kind !== 'all');

  return (
    <Screen title="History" eyebrow={data.group.name} tab="history" base={base}>
      <div className="filters">
        <label className="visually-hidden" htmlFor="filter-person">
          Person
        </label>
        <select id="filter-person" className={`filter${person ? ' filter-on' : ''}`} value={person} onChange={(e) => setPerson(e.target.value)}>
          <option value="">Everyone</option>
          {data.members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
        <label className="visually-hidden" htmlFor="filter-gym">
          Gym
        </label>
        <select id="filter-gym" className={`filter${gym ? ' filter-on' : ''}`} value={gym} onChange={(e) => setGym(e.target.value)}>
          <option value="">All gyms</option>
          {data.gyms.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
        <label className="visually-hidden" htmlFor="filter-kind">
          Type
        </label>
        <select id="filter-kind" className={`filter${kind !== 'all' ? ' filter-on' : ''}`} value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
          <option value="all">All types</option>
          <option value="use">Uses</option>
          <option value="purchase">Purchases</option>
          <option value="commented">With comment</option>
        </select>
        {filtered && (
          <button
            type="button"
            className="people-all"
            onClick={() => {
              setPerson('');
              setGym('');
              setKind('all');
            }}
          >
            Clear
          </button>
        )}
      </div>

      {months.length === 0 && (
        <p className="muted">
          {data.uses.length + data.purchases.length === 0 ? 'Nothing here yet. Add a purchase from Home to start.' : 'No entries match these filters.'}
        </p>
      )}

      {months.map((month) => (
        <section key={month.label} className="field">
          <h2>{month.label}</h2>
          <div className="card card-list">
            {month.entries.map((entry) => (
              <Link
                key={`${entry.kind}-${entry.id}`}
                className="row row-entry gymc"
                style={gymStyle(gymColor(entry.gymId))}
                to={`${base}/${entry.kind}/${entry.id}`}
              >
                <span className="gym-bar" aria-hidden="true" />
                <span className="row-text">
                  <span className="row-title">
                    {entry.title} {entry.kind === 'purchase' && <Stamp outline>PURCHASE</Stamp>}
                  </span>
                  <span className={`sub${entry.flagged && entry.kind === 'use' ? ' warn-text' : ''}`}>{entry.detail}</span>
                  {entry.note && <span className="sub entry-note">“{entry.note}”</span>}
                  {entry.stamps && entry.stamps.length > 0 && (
                    <span className="stamp-row">
                      {entry.stamps.map((s) => (
                        <Stamp key={s}>{s}</Stamp>
                      ))}
                    </span>
                  )}
                </span>
                <span className="row-amount row-amount-big">{entry.amount}</span>
                <Chevron />
              </Link>
            ))}
          </div>
        </section>
      ))}

      {months.length > 0 && <p className="hint">Tap an entry to edit or delete it.</p>}
    </Screen>
  );
}
