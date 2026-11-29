import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Ticket } from '../components/PunchCard';
import { Screen, StampedNote } from '../components/ui';
import { balanceFor, memberSummary } from '../core/ledger';
import { formatDate, plural } from '../lib/dates';
import { formatCents } from '../lib/money';
import { useGroup } from '../state/GroupContext';

function names(list: string[]): string {
  if (list.length <= 1) return list.join('');
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}

export function ViewerPicker({ onDone }: { onDone?: () => void }) {
  const { data, viewer, setViewer, activeMembers } = useGroup();
  return (
    <div className="app">
      <header className="header">
        <div>
          <div className="eyebrow">{data.group.name}</div>
          <h1>Who are you?</h1>
        </div>
      </header>
      <main className="page">
        <p className="muted">Pick your name. This phone will remember it; you can switch any time from Home.</p>
        <div className="picker-list">
          {activeMembers.map((m) => (
            <button
              key={m.id}
              type="button"
              className={m.id === viewer?.id ? 'btn btn-primary' : 'btn btn-secondary'}
              onClick={() => {
                setViewer(m.id);
                onDone?.();
              }}
            >
              {m.name}
            </button>
          ))}
        </div>
        {activeMembers.length === 0 && <p className="muted">This group has no active members yet.</p>}
        {viewer && onDone && (
          <button type="button" className="btn btn-plain" onClick={onDone}>
            Cancel
          </button>
        )}
      </main>
    </div>
  );
}

export function Home() {
  const { token, data, ledger, viewer, memberName, gymName, gymColor } = useGroup();
  const [picking, setPicking] = useState(false);
  const [showEmpty, setShowEmpty] = useState(false);
  const base = `/g/${token}`;

  if (!viewer || picking) return <ViewerPicker onDone={() => setPicking(false)} />;

  const currency = data.group.currency;
  const summary = memberSummary(ledger, viewer.id);
  const expiring = ledger.expiring.filter((e) => e.ownerId === viewer.id);
  const balances = data.gyms.map((gym) => ({ gym, balance: balanceFor(ledger, viewer.id, gym.id) }));
  const withPasses = balances.filter((b) => b.balance.remaining > 0);
  const without = balances.filter((b) => b.balance.remaining === 0);
  const shown = showEmpty ? [...withPasses, ...without] : withPasses;
  const warnFrom = new Set(expiring.map((e) => e.gymId));
  const myShortfalls = ledger.shortfalls.filter((s) => s.ownerId === viewer.id).length;

  return (
    <Screen
      title="My passes"
      eyebrow={data.group.name}
      tab="home"
      base={base}
      mark
      action={
        <button type="button" className="pill-button" onClick={() => setPicking(true)}>
          Viewing as {viewer.name}
        </button>
      }
      footer={
        <>
          <Link className="btn btn-primary" to={`${base}/use`}>
            Log a use
          </Link>
          <Link className="btn btn-secondary" to={`${base}/purchase`}>
            Add purchase
          </Link>
        </>
      }
    >
      <div className="stat-grid">
        <div className="card stat">
          <div className="stat-label">You are owed</div>
          <div className="stat-value">{formatCents(summary.owedToMeCents, currency)}</div>
          <div className="stat-sub">
            {summary.owedToMeCents > 0 ? `from ${names(summary.owedToMeFrom.map(memberName))}` : 'nothing outstanding'}
            {summary.unpricedOwedToMe > 0 && ` · plus ${plural(summary.unpricedOwedToMe, 'pass')} not priced yet`}
          </div>
        </div>
        <div className="card stat">
          <div className="stat-label">You owe</div>
          <div className="stat-value">{formatCents(summary.iOweCents, currency)}</div>
          <div className="stat-sub">
            {summary.iOweCents > 0 ? `to ${names(summary.iOweTo.map(memberName))}` : 'all settled'}
            {summary.unpricedIOwe > 0 && ` · plus ${plural(summary.unpricedIOwe, 'pass')} not priced yet`}
          </div>
        </div>
      </div>

      {expiring.length > 0 && (
        <StampedNote stamp="Expiring soon">
          {expiring.map((e) => (
            <div key={e.purchaseId}>
              <div className="stamped-main">
                {gymName(e.gymId)}: {plural(e.remaining, 'pass')} {e.remaining === 1 ? 'expires' : 'expire'}{' '}
                {formatDate(e.expiresOn)}
              </div>
              <div className="small warn-text">{e.daysLeft === 0 ? 'Last day today' : `${plural(e.daysLeft, 'day')} left`}</div>
            </div>
          ))}
        </StampedNote>
      )}

      {myShortfalls > 0 && (
        <StampedNote stamp="Check History">
          <div className="stamped-main">
            {plural(myShortfalls, 'use')} of your passes {myShortfalls === 1 ? 'is' : 'are'} for more passes than you had
            on that date.
          </div>
        </StampedNote>
      )}

      <section className="tickets">
        <div className="section-head">
          <h2>Balances</h2>
          <Link to={`${base}/overview`}>Group overview</Link>
        </div>
        {shown.map(({ gym, balance }) => (
          <Ticket
            key={gym.id}
            color={gymColor(gym.id)}
            name={gym.name}
            total={balance.purchasedTotal}
            left={balance.remaining}
            lost={balance.lost}
            sub={
              <>
                {balance.remaining > 0 && (
                  <div className={`small ${warnFrom.has(gym.id) ? 'warn-text' : 'muted'}`}>
                    {balance.nextExpiry ? `Expires ${formatDate(balance.nextExpiry)}` : 'No expiry date set'}
                    {balance.lost > 0 && ` · ${balance.lost} expired unused`}
                  </div>
                )}
                {balance.remaining === 0 && balance.lost > 0 && (
                  <div className="small muted">{balance.lost} expired unused</div>
                )}
              </>
            }
          />
        ))}
        {withPasses.length === 0 && !showEmpty && (
          <div className="card card-pad muted">You have no passes right now. Add a purchase to start.</div>
        )}
        {without.length > 0 && (
          <button type="button" className="link-row link-row-bare" aria-expanded={showEmpty} onClick={() => setShowEmpty(!showEmpty)}>
            {showEmpty ? 'Hide' : 'Show'} {plural(without.length, 'gym')} with no passes
          </button>
        )}
        {data.gyms.length === 0 && (
          <Link className="link-row link-row-bare" to={`${base}/settings/gym/new`}>
            Add your first gym
          </Link>
        )}
      </section>
    </Screen>
  );
}
