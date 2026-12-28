import { useMemo, useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Choice, HeaderLink, Note, Screen, TextField, friendlyError } from '../components/ui';
import { computeLedger, currenciesInUse } from '../core/ledger';
import { currencyInfo, isCurrencyCode } from '../lib/currencies';
import { isISODate } from '../lib/dates';
import { amountToInput, currencySymbol, formatMoney, moneyError, parseMoney } from '../lib/money';
import { useGroup } from '../state/GroupContext';
import { useToast } from '../state/ToastContext';

export function RepaymentForm() {
  const { token, data, today, mutate, memberName } = useGroup();
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const base = `/g/${token}`;
  const editing = id ? data.repayments.find((r) => r.id === id) : undefined;

  const mainCurrency = data.group.currency;
  const [form, setForm] = useState(() => {
    if (editing) {
      const currency = editing.currency || mainCurrency;
      return {
        fromId: editing.from_member_id,
        toId: editing.to_member_id,
        currency,
        amount: amountToInput(editing.amount_cents, currency),
        date: editing.paid_on,
      };
    }
    // "Record repayment" on Settle up opens this in that debt's currency.
    const wanted = params.get('currency');
    const currency = isCurrencyCode(wanted) ? wanted : mainCurrency;
    return {
      fromId: params.get('from') ?? '',
      toId: params.get('to') ?? '',
      currency,
      amount: params.get('amount') ? amountToInput(Number(params.get('amount')), currency) : '',
      date: today,
    };
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { showToast } = useToast();

  // What each pair owes leaving out the repayment being edited.
  const baseLedger = useMemo(
    () => computeLedger({ ...data, repayments: data.repayments.filter((r) => r.id !== editing?.id) }, today),
    [data, editing?.id, today],
  );

  if (id && !editing) {
    return (
      <Screen title="Repayment not found" base={base} action={<HeaderLink to={`${base}/settle`}>Back</HeaderLink>}>
        <p className="muted">This repayment no longer exists. Someone may have deleted it.</p>
      </Screen>
    );
  }

  const { fromId, toId, currency, amount, date } = form;
  const people = data.members.filter((m) => m.active || m.id === fromId || m.id === toId);
  const options = people.map((m) => ({ value: m.id, label: m.name }));
  const parsed = parseMoney(amount, currency);
  const cents = parsed.ok ? parsed.amount : null;
  // Only currencies the group uses: its main one and each gym's own. (Plus the
  // one this form was opened in, in case its gym has since changed currency.)
  const currencies = [...new Set([...currenciesInUse(data), currency])];

  // What the payer owes the receiver in this currency, leaving out the repayment being edited.
  const owedIn = (code: string): number => {
    if (!fromId || !toId || fromId === toId) return 0;
    return baseLedger.debts.find((d) => d.debtorId === fromId && d.creditorId === toId && d.currency === code)?.amountCents ?? 0;
  };
  const owed = owedIn(currency);
  /** An amount typed in one currency means nothing in another, so start again from what is owed in the new one. */
  const changeCurrency = (code: string) => {
    if (code === currency) return;
    const debt = owedIn(code);
    setForm({ ...form, currency: code, amount: debt > 0 ? amountToInput(debt, code) : '' });
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found: Record<string, string> = {};
    if (!fromId) found.from = 'Choose who paid.';
    if (!toId) found.to = 'Choose who was paid.';
    else if (fromId === toId) found.to = 'Choose two different people.';
    if (!parsed.ok && parsed.reason !== 'invalid') found.amount = moneyError(parsed.reason, currency);
    else if (cents === null || cents <= 0) {
      found.amount = `Enter an amount above zero, like ${currencyInfo(currency).decimals === 0 ? '3000' : '17.45'}.`;
    }
    if (!isISODate(date)) found.date = 'Enter the date paid.';
    setErrors(found);
    if (Object.keys(found).length > 0 || saving) return;
    setSaving(true);
    setError(null);
    try {
      await mutate((api, t) =>
        api.saveRepayment(t, { id: editing?.id, from_member_id: fromId, to_member_id: toId, amount_cents: cents!, paid_on: date, currency }),
      );
      showToast(editing ? 'Repayment updated' : 'Repayment recorded');
      navigate(`${base}/settle`);
    } catch (e) {
      setError(friendlyError(e));
      setSaving(false);
    }
  }

  async function confirmRemove() {
    if (!editing) return;
    setConfirmDelete(false);
    setSaving(true);
    try {
      await mutate((api, t) => api.deleteRepayment(t, editing.id));
      showToast('Repayment deleted');
      navigate(`${base}/settle`);
    } catch (e) {
      setError(friendlyError(e));
      setSaving(false);
    }
  }

  return (
    <form className="app" onSubmit={submit} noValidate>
      <header className="header">
        <h1>{editing ? 'Edit repayment' : 'Record repayment'}</h1>
        <HeaderLink to={`${base}/settle`}>Cancel</HeaderLink>
      </header>
      <main className="page form">
        <div className="field">
          <Choice label="Who paid" layout="grid4" options={options} value={fromId} onChange={(v) => setForm({ ...form, fromId: v })} />
          {errors.from && (
            <div className="field-error" role="alert">
              {errors.from}
            </div>
          )}
        </div>
        <div className="field">
          <Choice label="Paid to" layout="grid4" options={options} value={toId} onChange={(v) => setForm({ ...form, toId: v })} />
          {errors.to && (
            <div className="field-error" role="alert">
              {errors.to}
            </div>
          )}
        </div>
        {currencies.length > 1 && (
          <div className="field">
            <Choice
              label="Currency"
              options={currencies.map((c) => ({ value: c, label: c }))}
              value={currency}
              onChange={changeCurrency}
            />
            <p className="hint">
              The currency that was actually paid. It only reduces what is owed in {currencyInfo(currency).name} ({currency});
              nothing is converted.
            </p>
          </div>
        )}
        <div className="two-col">
          <TextField
            label={`Amount (${currencySymbol(currency)})`}
            inputMode={currencyInfo(currency).decimals === 0 ? 'numeric' : 'decimal'}
            value={amount}
            error={errors.amount}
            onChange={(v) => setForm({ ...form, amount: v })}
          />
          <TextField label="Paid on" type="date" value={date} error={errors.date} onChange={(v) => setForm({ ...form, date: v })} />
        </div>

        {fromId && toId && fromId !== toId && (
          <Note tone={cents !== null && cents > owed ? 'warning' : 'info'}>
            {owed > 0
              ? `${memberName(fromId)} owes ${memberName(toId)} ${formatMoney(owed, currency)}. Paying part of it is fine.`
              : `${memberName(fromId)} doesn’t owe ${memberName(toId)} anything${currencies.length > 1 ? ` in ${currency}` : ''} right now.`}
            {cents !== null && cents > owed &&
              ` This is ${formatMoney(cents - owed, currency)} more, so ${memberName(toId)} would then owe ${memberName(fromId)} the difference.`}
          </Note>
        )}
        {error && <Note tone="warning">{error}</Note>}

        {editing && (
          <button type="button" className="btn btn-danger" onClick={() => setConfirmDelete(true)} disabled={saving}>
            Delete this repayment
          </button>
        )}
      </main>
      <div className="bottom">
        <div className="footer">
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : editing ? 'Save changes' : 'Save repayment'}
          </button>
        </div>
      </div>
      <ConfirmDialog
        open={confirmDelete}
        title="Delete this repayment?"
        message="The amount owed will go back up."
        confirmLabel="Delete repayment"
        cancelLabel="Keep"
        busy={saving}
        onConfirm={confirmRemove}
        onCancel={() => setConfirmDelete(false)}
      />
    </form>
  );
}
