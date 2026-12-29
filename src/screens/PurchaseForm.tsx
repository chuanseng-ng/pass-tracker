import { useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { GymChoice } from '../components/GymChoice';
import { Choice, HeaderLink, Note, Screen, TextField, friendlyError } from '../components/ui';
import { addDays, balanceFor, gymCurrency } from '../core/ledger';
import { currencyInfo } from '../lib/currencies';
import { isISODate } from '../lib/dates';
import { amountToInput, currencySymbol, formatMoney, moneyError, parseMoney } from '../lib/money';
import { useGroup } from '../state/GroupContext';
import { useToast } from '../state/ToastContext';

export function PurchaseForm() {
  const { token, data, ledger, today, viewer, mutate, outletsOf, gym: gymById } = useGroup();
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const base = `/g/${token}`;
  const editing = id ? data.purchases.find((p) => p.id === id) : undefined;
  const returnTo = params.get('return'); // 'use' | 'settle' | null

  const defaultExpiry = (gymId: string, boughtOn: string): string => {
    const days = gymById(gymId)?.default_validity_days;
    return days && isISODate(boughtOn) ? addDays(boughtOn, days) : '';
  };

  const [form, setForm] = useState(() => {
    if (editing) {
      return {
        gymId: editing.gym_id,
        outletId: editing.outlet_id,
        ownerId: editing.owner_id,
        count: String(editing.pass_count),
        price:
          editing.total_price_cents === null
            ? ''
            : amountToInput(editing.total_price_cents, gymCurrency(gymById(editing.gym_id), data.group.currency)),
        boughtOn: editing.purchased_on,
        expiresOn: editing.expires_on ?? '',
        // Never overwrite an expiry (or a deliberate blank) on an existing batch.
        expiryTouched: true,
      };
    }
    // Pre-fill from this person's most recent purchase.
    const last = viewer
      ? [...data.purchases].filter((p) => p.owner_id === viewer.id).sort((a, b) => (a.created_at < b.created_at ? -1 : 1)).at(-1)
      : undefined;
    const gymId = params.get('gym') ?? last?.gym_id ?? data.gyms[0]?.id ?? '';
    const wantedOutlet = params.get('outlet') ?? (last?.gym_id === gymId ? last.outlet_id : null);
    const outlets = data.outlets.filter((o) => o.gym_id === gymId);
    const boughtOn = params.get('date') ?? today;
    return {
      gymId,
      outletId: outlets.some((o) => o.id === wantedOutlet) ? wantedOutlet : outlets.length === 1 ? outlets[0].id : null,
      ownerId: viewer?.id ?? '',
      count: '',
      price: '',
      boughtOn,
      expiresOn: defaultExpiry(gymId, boughtOn),
      expiryTouched: false,
    };
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { showToast } = useToast();

  if (id && !editing) {
    return (
      <Screen title="Entry not found" base={base} action={<HeaderLink to={`${base}/history`}>Back</HeaderLink>}>
        <p className="muted">This purchase no longer exists. Someone may have deleted it.</p>
      </Screen>
    );
  }

  const { gymId, outletId, ownerId, count, price, boughtOn, expiresOn } = form;
  const gym = gymById(gymId);
  const outlets = outletsOf(gymId);
  const payers = data.members.filter((m) => m.active || m.id === ownerId);
  const countNumber = /^\d+$/.test(count.trim()) ? Number(count) : NaN;
  // The price is in the chosen gym's currency; switching gym switches the currency.
  const currency = gymCurrency(gym, data.group.currency);
  const parsedPrice = price.trim() === '' ? null : parseMoney(price, currency);
  const priceCents = parsedPrice?.ok ? parsedPrice.amount : null;
  // An existing price is a number in the currency of the gym it was saved at.
  // Moving the purchase to a gym with another currency would relabel that
  // number (S$174.50 would become RM 174.50) and change what people owe, so
  // it is refused until the price has been cleared and saved.
  const savedCurrency = editing ? gymCurrency(gymById(editing.gym_id), data.group.currency) : currency;
  const relabelsPrice = Boolean(editing && editing.total_price_cents !== null && currency !== savedCurrency && price.trim() !== '');
  const relabelMessage = relabelsPrice
    ? `This purchase has a price in ${currencyInfo(savedCurrency).name} (${savedCurrency}), and ${gym?.name ?? 'that gym'} uses ${currencyInfo(currency).name} (${currency}). Nothing is converted, so it can’t be moved with its price. Clear the price and save, then enter it again in ${currency}.`
    : null;
  const cancelTo = editing ? (returnTo === 'settle' ? `${base}/settle` : `${base}/history`) : returnTo === 'use' ? `${base}/use` : base;

  /** Follow the gym default until the person types their own expiry. */
  const withExpiry = (next: typeof form) =>
    next.expiryTouched ? next : { ...next, expiresOn: defaultExpiry(next.gymId, next.boughtOn) };

  /**
   * What counts as a valid amount depends on the gym's currency, so a
   * message about the amount is dropped as soon as either is changed.
   */
  const clearPriceError = () =>
    setErrors((current) => Object.fromEntries(Object.entries(current).filter(([field]) => field !== 'price')));

  function validate(): Record<string, string> {
    const found: Record<string, string> = {};
    if (!gymId) found.gym = 'Choose a gym.';
    else if (relabelMessage) found.gym = relabelMessage;
    if (!ownerId) found.owner = 'Choose who paid.';
    if (!(countNumber >= 1)) found.count = 'Enter how many passes, as a whole number of 1 or more.';
    if (parsedPrice && !parsedPrice.ok) found.price = moneyError(parsedPrice.reason, currency, ', or leave it blank');
    if (!isISODate(boughtOn)) found.boughtOn = 'Enter the date bought.';
    if (expiresOn && !isISODate(expiresOn)) found.expiresOn = 'Enter a date, or leave it blank.';
    else if (expiresOn && isISODate(boughtOn) && expiresOn < boughtOn) found.expiresOn = 'Expiry can’t be before the date bought.';
    return found;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length > 0 || saving) return;
    setSaving(true);
    setError(null);
    try {
      await mutate((api, t) =>
        api.savePurchase(t, {
          id: editing?.id,
          gym_id: gymId,
          outlet_id: outletId,
          owner_id: ownerId,
          purchased_on: boughtOn,
          pass_count: countNumber,
          total_price_cents: priceCents,
          expires_on: expiresOn || null,
        }),
      );
      showToast(editing ? 'Purchase updated' : 'Purchase saved');
      if (returnTo === 'use' && !editing) {
        // Back to the use form with the buyer selected as the pass owner.
        const back = new URLSearchParams({ gym: gymId, owner: ownerId });
        if (outletId) back.set('outlet', outletId);
        // 'session' keeps a use that was being logged from a planned session linked to it.
        for (const key of ['climber', 'count', 'date', 'session']) {
          const value = params.get(key);
          if (value) back.set(key, value);
        }
        navigate(`${base}/use?${back.toString()}`);
      } else {
        navigate(cancelTo);
      }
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
      await mutate((api, t) => api.deletePurchase(t, editing.id));
      showToast('Purchase deleted');
      navigate(cancelTo);
    } catch (e) {
      setError(friendlyError(e));
      setSaving(false);
    }
  }

  return (
    <form className="app" onSubmit={submit} noValidate>
      <header className="header">
        <h1>{editing ? 'Edit purchase' : 'Add purchase'}</h1>
        <HeaderLink to={cancelTo}>Cancel</HeaderLink>
      </header>
      <main className="page form">
        <div className="field">
          <GymChoice
            gyms={data.gyms}
            value={gymId}
            first={(g) => (viewer ? balanceFor(ledger, viewer.id, g).purchasedTotal > 0 : false)}
            onChange={(g) => {
              const gymOutlets = outletsOf(g);
              setForm(withExpiry({ ...form, gymId: g, outletId: gymOutlets.length === 1 ? gymOutlets[0].id : null }));
              clearPriceError();
            }}
          />
          {/* Shown as soon as the gym is switched, not only after pressing Save. */}
          {(relabelMessage ?? errors.gym) && (
            <div className="field-error" role="alert">
              {relabelMessage ?? errors.gym}
            </div>
          )}
        </div>

        {outlets.length > 0 && (
          <Choice
            label="Bought at"
            options={outlets.map((o) => ({ value: o.id, label: o.name }))}
            value={outletId}
            onChange={(o) => setForm({ ...form, outletId: o })}
          />
        )}

        <div className="field">
          <Choice
            label="Paid by"
            layout="grid4"
            options={payers.map((m) => ({ value: m.id, label: m.name }))}
            value={ownerId}
            onChange={(o) => setForm({ ...form, ownerId: o })}
          />
          {errors.owner && (
            <div className="field-error" role="alert">
              {errors.owner}
            </div>
          )}
        </div>

        <div className="two-col">
          <TextField
            label="Number of passes"
            inputMode="numeric"
            value={count}
            error={errors.count}
            onChange={(v) => setForm({ ...form, count: v })}
          />
          <TextField
            label={`Total paid (${currencySymbol(currency)})`}
            inputMode={currencyInfo(currency).decimals === 0 ? 'numeric' : 'decimal'}
            value={price}
            error={errors.price}
            placeholder="Optional"
            onChange={(v) => {
              setForm({ ...form, price: v });
              clearPriceError();
            }}
          />
        </div>

        {gym && currency !== data.group.currency && (
          <p className="hint">
            {gym.name} is priced in {currencyInfo(currency).name} ({currency}), not the group’s {data.group.currency}. What
            people owe for these passes stays in {currency}.
          </p>
        )}

        {priceCents !== null && countNumber >= 1 ? (
          <Note>
            {formatMoney(priceCents / countNumber, currency)} per pass. This is what others repay when they use one.
          </Note>
        ) : (
          price.trim() === '' && (
            <Note>
              No price entered. If someone else uses one of these passes, the amount they owe can’t be worked out until
              you add it.
            </Note>
          )
        )}

        <div className="two-col">
          <TextField
            label="Bought on"
            type="date"
            value={boughtOn}
            error={errors.boughtOn}
            onChange={(v) => setForm(withExpiry({ ...form, boughtOn: v }))}
          />
          <TextField
            label="Expires on"
            type="date"
            value={expiresOn}
            error={errors.expiresOn}
            onChange={(v) => setForm({ ...form, expiresOn: v, expiryTouched: true })}
          />
        </div>
        <p className="hint">
          {gym?.default_validity_days
            ? editing
              ? `${gym.name}'s default is ${gym.default_validity_days} days. Leave the expiry blank if these passes don't expire.`
              : `Expiry is pre-filled from ${gym.name}'s default of ${gym.default_validity_days} days. Change it if this batch differs.`
            : `${gym ? `${gym.name} has no default validity set. ` : ''}Leave the expiry blank if these passes don't expire or you don't know yet.`}
        </p>

        {error && <Note tone="warning">{error}</Note>}

        {editing && (
          <button type="button" className="btn btn-danger" onClick={() => setConfirmDelete(true)} disabled={saving}>
            Delete this purchase
          </button>
        )}
      </main>
      <div className="bottom">
        <div className="footer">
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : editing ? 'Save changes' : 'Save purchase'}
          </button>
        </div>
      </div>
      <ConfirmDialog
        open={confirmDelete}
        title="Delete this purchase?"
        message="Uses that drew on it will show as short of passes, and amounts owed will be recalculated."
        confirmLabel="Delete purchase"
        cancelLabel="Keep"
        busy={saving}
        onConfirm={confirmRemove}
        onCancel={() => setConfirmDelete(false)}
      />
    </form>
  );
}
