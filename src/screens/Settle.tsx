import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Chevron, Screen } from '../components/ui';
import { currenciesInUse, type PairDebt } from '../core/ledger';
import { formatDate, plural } from '../lib/dates';
import { formatMoney } from '../lib/money';
import { useGroup } from '../state/GroupContext';

const RECENT = 5;

export function Settle() {
  const { token, data, ledger, memberName, gymName } = useGroup();
  const [showAll, setShowAll] = useState(false);
  const base = `/g/${token}`;
  const mainCurrency = data.group.currency;
  // More than one currency in play: a gym with its own, or an entry left in another one.
  const severalCurrencies =
    new Set([...currenciesInUse(data), ...ledger.debts.map((d) => d.currency), ...data.repayments.map((r) => r.currency || mainCurrency)])
      .size > 1;

  const repayments = [...data.repayments].sort((a, b) =>
    a.paid_on !== b.paid_on ? (a.paid_on < b.paid_on ? 1 : -1) : a.created_at < b.created_at ? 1 : -1,
  );
  const shownRepayments = showAll ? repayments : repayments.slice(0, RECENT);

  /** Plain-language lines explaining how a pair's figure in one currency came about. */
  function explain(debt: PairDebt): string[] {
    const money = (amount: number) => formatMoney(amount, debt.currency);
    const lines: string[] = [];
    for (const line of debt.lines) {
      const what = `${plural(line.passCount, `${gymName(line.gymId)} pass`)} at ${money(line.unitPriceCents)}`;
      lines.push(
        line.debtorId === debt.debtorId
          ? what
          : `Less ${what} that ${memberName(line.debtorId)} used from ${memberName(line.creditorId)}`,
      );
    }
    if (debt.repaidByDebtorCents > 0) lines.push(`${money(debt.repaidByDebtorCents)} already repaid`);
    if (debt.repaidByCreditorCents > 0) {
      lines.push(`${memberName(debt.creditorId)} paid ${memberName(debt.debtorId)} ${money(debt.repaidByCreditorCents)}`);
    }
    return lines;
  }

  return (
    <Screen title="Settle up" eyebrow={data.group.name} tab="settle" base={base}>
      <h2>Outstanding</h2>
      {ledger.debts.length === 0 && (
        <div className="card card-pad">
          <div className="debt-title">Everyone is settled up</div>
          <div className="sub">Nobody owes anybody for passes right now.</div>
        </div>
      )}
      {ledger.debts.map((debt) => (
        <div className="card card-pad debt-card" key={`${debt.debtorId}-${debt.creditorId}-${debt.currency}`}>
          <div className="debt-top">
            <div className="debt-title">
              {memberName(debt.debtorId)} owes {memberName(debt.creditorId)}
            </div>
            <div className="debt-amount">{debt.amountCents > 0 ? formatMoney(debt.amountCents, debt.currency) : 'Not priced'}</div>
          </div>
          {debt.amountCents > 0 && (
            <>
              <div className="sub">
                {explain(debt).map((line) => (
                  <div key={line}>{line}</div>
                ))}
              </div>
              <Link
                className="btn btn-outline"
                to={`${base}/repay?from=${debt.debtorId}&to=${debt.creditorId}&amount=${debt.amountCents}&currency=${debt.currency}`}
                aria-label={severalCurrencies ? `Record repayment in ${debt.currency}` : undefined}
              >
                Record repayment
              </Link>
            </>
          )}
          {debt.unpriced.map((u) => (
            <div className="field" key={`${u.purchaseId}-${u.debtorId}`}>
              <div className="sub warn-text">
                {memberName(u.debtorId)} used {plural(u.passCount, `${gymName(u.gymId)} pass`)} of {memberName(u.creditorId)}
                ’s. Price not set for this batch, so the amount can’t be worked out yet.
              </div>
              <Link className="btn btn-plain" to={`${base}/purchase/${u.purchaseId}?return=settle`}>
                Set batch price
              </Link>
            </div>
          ))}
        </div>
      ))}

      <h2 className="section-title">Recent repayments</h2>
      {repayments.length === 0 ? (
        <p className="muted">No repayments recorded yet.</p>
      ) : (
        <div className="card card-list">
          {shownRepayments.map((r) => (
            <Link className="row" key={r.id} to={`${base}/repay/${r.id}`}>
              <span className="row-text">
                <span className="row-title">
                  {memberName(r.from_member_id)} paid {memberName(r.to_member_id)}
                </span>
                <span className="sub">{formatDate(r.paid_on)}</span>
              </span>
              <span className="row-end">
                <span className="row-amount">{formatMoney(r.amount_cents, r.currency || mainCurrency)}</span>
                <Chevron />
              </span>
            </Link>
          ))}
          {repayments.length > RECENT && (
            <button type="button" className="link-row" onClick={() => setShowAll(!showAll)}>
              {showAll ? 'Show fewer' : `Show all ${repayments.length} repayments`}
            </button>
          )}
        </div>
      )}
      <p className="hint">
        Amounts are netted per pair. If two people owe each other, only the difference shows.
        {severalCurrencies && ' Each currency is kept separate: nothing is converted, and a repayment only counts against what is owed in the currency it was paid in.'}{' '}
        Tap a repayment to change or delete it.
      </p>
    </Screen>
  );
}
