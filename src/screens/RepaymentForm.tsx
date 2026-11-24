import { useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Choice, HeaderLink, Note, Screen, TextField, friendlyError } from '../components/ui';
import { computeLedger } from '../core/ledger';
import { isISODate } from '../lib/dates';
import { centsToInput, formatCents, parseMoneyToCents } from '../lib/money';
import { useGroup } from '../state/GroupContext';

export function RepaymentForm() {
  const { token, data, today, mutate, memberName } = useGroup();
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const base = `/g/${token}`;
  const editing = id ? data.repayments.find((r) => r.id === id) : undefined;

  const [form, setForm] = useState(() =>
    editing
      ? { fromId: editing.from_member_id, toId: editing.to_member_id, amount: centsToInput(editing.amount_cents), date: editing.paid_on }
      : {
          fromId: params.get('from') ?? '',
          toId: params.get('to') ?? '',
          amount: params.get('amount') ? centsToInput(Number(params.get('amount'))) : '',
          date: today,
        },
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (id && !editing) {
    return (
      <Screen title="Repayment not found" base={base} action={<HeaderLink to={`${base}/settle`}>Back</HeaderLink>}>
        <p className="muted">This repayment no longer exists. Someone may have deleted it.</p>
      </Screen>
    );
  }

  const { fromId, toId, amount, date } = form;
  const people = data.members.filter((m) => m.active || m.id === fromId || m.id === toId);
  const options = people.map((m) => ({ value: m.id, label: m.name }));
  const cents = parseMoneyToCents(amount);
  const currency = data.group.currency;

  // What the payer owes the receiver, leaving out the repayment being edited.
  let owed = 0;
  if (fromId && toId && fromId !== toId) {
    const ledger = computeLedger({ ...data, repayments: data.repayments.filter((r) => r.id !== editing?.id) }, today);
    const debt = ledger.debts.find((d) => d.debtorId === fromId && d.creditorId === toId);
    owed = debt?.amountCents ?? 0;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found: Record<string, string> = {};
    if (!fromId) found.from = 'Choose who paid.';
    if (!toId) found.to = 'Choose who was paid.';
    else if (fromId === toId) found.to = 'Choose two different people.';
    if (cents === null || cents <= 0) found.amount = 'Enter an amount above zero, like 17.45.';
    if (!isISODate(date)) found.date = 'Enter the date paid.';
    setErrors(found);
    if (Object.keys(found).length > 0 || saving) return;
    setSaving(true);
    setError(null);
    try {
      await mutate((api, t) =>
        api.saveRepayment(t, { id: editing?.id, from_member_id: fromId, to_member_id: toId, amount_cents: cents!, paid_on: date }),
      );
      navigate(`${base}/settle`);
    } catch (e) {
      setError(friendlyError(e));
      setSaving(false);
    }
  }

  async function remove() {
    if (!editing || !window.confirm('Delete this repayment? The amount owed will go back up.')) return;
    setSaving(true);
    try {
      await mutate((api, t) => api.deleteRepayment(t, editing.id));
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
        <div className="two-col">
          <TextField
            label="Amount (S$)"
            inputMode="decimal"
            value={amount}
            error={errors.amount}
            onChange={(v) => setForm({ ...form, amount: v })}
          />
          <TextField label="Paid on" type="date" value={date} error={errors.date} onChange={(v) => setForm({ ...form, date: v })} />
        </div>

        {fromId && toId && fromId !== toId && (
          <Note tone={cents !== null && cents > owed ? 'warning' : 'info'}>
            {owed > 0
              ? `${memberName(fromId)} owes ${memberName(toId)} ${formatCents(owed, currency)}. Paying part of it is fine.`
              : `${memberName(fromId)} doesn’t owe ${memberName(toId)} anything right now.`}
            {cents !== null && cents > owed &&
              ` This is ${formatCents(cents - owed, currency)} more, so ${memberName(toId)} would then owe ${memberName(fromId)} the difference.`}
          </Note>
        )}
        {error && <Note tone="warning">{error}</Note>}

        {editing && (
          <button type="button" className="btn btn-danger" onClick={remove} disabled={saving}>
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
    </form>
  );
}
