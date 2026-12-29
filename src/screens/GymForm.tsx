import { useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { gymStyle } from '../components/PunchCard';
import { HeaderLink, Note, Screen, SelectField, TextField, friendlyError } from '../components/ui';
import { gymCurrencyLocked } from '../core/ledger';
import { CURRENCIES, currencyInfo, currencyLabel } from '../lib/currencies';
import { GYM_COLORS, automaticColorFor, gymColorByKey, isGymColorKey } from '../lib/gymColors';
import { timeZoneOptions, zoneCity, zoneLabel } from '../lib/timezones';
import { useGroup } from '../state/GroupContext';
import { useToast } from '../state/ToastContext';

interface OutletDraft {
  /** Missing for an outlet that has not been saved yet. */
  id?: string;
  name: string;
  removed?: boolean;
}

export function GymForm() {
  const { token, data, mutate, gym: gymById, outletsOf, groupZone } = useGroup();
  const { id } = useParams();
  const navigate = useNavigate();
  const base = `/g/${token}`;
  const editing = id ? gymById(id) : undefined;

  const [savedGymId, setSavedGymId] = useState<string | undefined>(editing?.id);
  const targetId = savedGymId ?? editing?.id;
  const [name, setName] = useState(editing?.name ?? '');
  const [days, setDays] = useState(editing?.default_validity_days ? String(editing.default_validity_days) : '');
  /** A palette key, or null for automatic. */
  const savedColor = editing?.color;
  const [color, setColor] = useState<string | null>(isGymColorKey(savedColor) ? savedColor : null);
  const automatic = automaticColorFor(data.gyms, targetId);
  /** A currency code, or '' for the group's main currency. */
  const [currency, setCurrency] = useState(editing?.currency ?? '');
  /** An IANA zone for a gym abroad, or '' for the group's time zone. */
  const [timeZone, setTimeZone] = useState(editing?.time_zone ?? '');
  const mainCurrency = data.group.currency;
  const currencyLocked = targetId ? gymCurrencyLocked(data, targetId) : false;
  const effectiveCurrency = currency || mainCurrency;
  const currencyOptions = [
    { value: '', label: `Group currency (${mainCurrency})` },
    // The gym's own code is always offered, even if it is not one the app lists.
    ...[...new Set([...CURRENCIES.map((c) => c.code), ...(editing?.currency ? [editing.currency] : [])])].map((code) => ({
      value: code,
      label: currencyLabel(code),
    })),
  ];
  const [outlets, setOutlets] = useState<OutletDraft[]>(() => (editing ? outletsOf(editing.id).map((o) => ({ id: o.id, name: o.name })) : []));
  const [newOutlet, setNewOutlet] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { showToast } = useToast();

  if (id && !editing) {
    return (
      <Screen title="Gym not found" base={base} action={<HeaderLink to={`${base}/settings`}>Back</HeaderLink>}>
        <p className="muted">This gym no longer exists.</p>
      </Screen>
    );
  }

  const setOutlet = (index: number, change: Partial<OutletDraft>) =>
    setOutlets(outlets.map((o, i) => (i === index ? { ...o, ...change } : o)));

  function addOutlet() {
    if (!newOutlet.trim()) return;
    setOutlets([...outlets, { name: newOutlet.trim() }]);
    setNewOutlet('');
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found: Record<string, string> = {};
    if (!name.trim()) found.name = 'Enter the gym’s name.';
    const daysNumber = days.trim() === '' ? null : /^\d+$/.test(days.trim()) && Number(days) > 0 ? Number(days) : NaN;
    if (Number.isNaN(daysNumber)) found.days = 'Enter a whole number of days, or leave it blank.';
    const drafts: OutletDraft[] = [...outlets, ...(newOutlet.trim() ? [{ name: newOutlet.trim() }] : [])];
    const kept = drafts.filter((o) => !o.removed);
    if (kept.some((o) => !o.name.trim())) found.outlets = 'Outlet names can’t be blank. Remove the outlet instead.';
    else if (new Set(kept.map((o) => o.name.trim().toLowerCase())).size !== kept.length) found.outlets = 'Two outlets have the same name.';
    setErrors(found);
    if (Object.keys(found).length > 0 || saving) return;

    setSaving(true);
    setError(null);
    let nextOutlets = drafts.map((o) => ({ ...o }));
    try {
      await mutate(
        async (api, t) => {
          const gym = await api.saveGym(t, {
            id: targetId,
            name: name.trim(),
            default_validity_days: daysNumber,
            color,
            currency: currency || null,
            time_zone: timeZone || null,
          });
          setSavedGymId(gym.id);
          const before = new Map((targetId ? outletsOf(targetId) : []).map((o) => [o.id, o.name]));
          // Removals first, so a freed-up name can be reused in the same save.
          for (const o of drafts) {
            if (o.id && o.removed) {
              await api.deleteOutlet(t, o.id);
              nextOutlets = nextOutlets.filter((item) => item.id !== o.id);
            }
          }
          for (let i = 0; i < nextOutlets.length; i++) {
            const o = nextOutlets[i];
            if (o.removed) continue;
            const trimmed = o.name.trim();
            if (!o.id) {
              const created = await api.saveOutlet(t, { gym_id: gym.id, name: trimmed });
              nextOutlets[i] = { id: created.id, name: created.name };
            } else if (before.get(o.id) !== trimmed) {
              const updated = await api.saveOutlet(t, { id: o.id, gym_id: gym.id, name: trimmed });
              nextOutlets[i] = { id: updated.id, name: updated.name };
            }
          }
        },
        { reloadOnError: true },
      );
      showToast(editing ? 'Gym updated' : 'Gym saved');
      navigate(`${base}/settings`);
    } catch (e) {
      // Resync local form state with what already committed, and un-hide any outlet whose removal failed.
      setOutlets(nextOutlets.map((o) => ({ id: o.id, name: o.name })));
      setNewOutlet('');
      setError(friendlyError(e));
      setSaving(false);
    }
  }

  async function confirmRemove() {
    if (!editing) return;
    setConfirmDelete(false);
    setSaving(true);
    try {
      await mutate((api, t) => api.deleteGym(t, editing.id));
      showToast('Gym deleted');
      navigate(`${base}/settings`);
    } catch (e) {
      setError(friendlyError(e));
      setSaving(false);
    }
  }

  return (
    <form className="app" onSubmit={submit} noValidate>
      <header className="header">
        <h1>{editing ? 'Edit gym' : 'Add a gym'}</h1>
        <HeaderLink to={`${base}/settings`}>Cancel</HeaderLink>
      </header>
      <main className="page form">
        <TextField label="Gym name" value={name} onChange={setName} error={errors.name} />
        <div className="field">
          <TextField
            label="Default validity (days)"
            inputMode="numeric"
            value={days}
            onChange={setDays}
            error={errors.days}
            placeholder="Optional"
          />
          <p className="hint">
            How long a new batch of passes lasts. Used to pre-fill the expiry date when adding a purchase; leave blank if
            it varies or you don’t know.
          </p>
        </div>

        <div className="field">
          <div className="label" id="gym-colour-label">
            Colour
          </div>
          <div className="swatches" role="radiogroup" aria-labelledby="gym-colour-label">
            <button
              type="button"
              role="radio"
              aria-checked={color === null}
              className="chip chip-auto gymc"
              style={gymStyle(automatic)}
              onClick={() => setColor(null)}
            >
              <span className="dot" aria-hidden="true" />
              Automatic
            </button>
            {GYM_COLORS.map((c) => (
              <button
                key={c.key}
                type="button"
                role="radio"
                aria-checked={color === c.key}
                aria-label={c.name}
                title={c.name}
                className="swatch gymc"
                style={gymStyle(c)}
                onClick={() => setColor(c.key)}
              />
            ))}
          </div>
          <p className="hint">
            {color === null
              ? `Automatic gives this gym a colour no other gym is using: ${automatic.name} at the moment.`
              : `${gymColorByKey(color)?.name ?? 'This colour'} will be used for this gym, for everyone in the group.`}{' '}
            The colour is only for telling gyms apart.
          </p>
        </div>

        <div className="field">
          <SelectField label="Currency" value={currency} onChange={setCurrency} options={currencyOptions} disabled={currencyLocked} />
          <p className="hint">
            {currencyLocked
              ? `Locked: this gym already has purchases with a price in ${currencyInfo(effectiveCurrency).name} (${effectiveCurrency}), and changing the currency would change what people owe. For another currency, add a new gym.`
              : currency === ''
                ? `Passes bought here are priced in the group’s main currency, ${mainCurrency}. For a gym abroad, choose the currency it charges; what people owe is then kept separately in that currency and never converted.`
                : `Passes bought here are priced in ${currencyInfo(currency).name} (${currency}). What people owe for them is kept separately in that currency and never converted.`}
          </p>
        </div>

        <div className="field">
          <SelectField
            label="Time zone"
            value={timeZone}
            onChange={setTimeZone}
            options={[{ value: '', label: `Group time zone (${zoneCity(groupZone) ?? groupZone})` }, ...timeZoneOptions([editing?.time_zone])]}
          />
          <p className="hint">
            {timeZone === ''
              ? `Times of sessions planned here are ${zoneLabel(groupZone)}, the group’s. For a gym abroad, choose its own zone.`
              : `Times of sessions planned here are ${zoneLabel(timeZone)}.`}{' '}
            Changing this changes how the times of sessions already planned here convert for anyone in another zone.
          </p>
        </div>

        <fieldset className="field" style={{ border: 0, margin: 0, padding: 0 }}>
          <legend className="label" style={{ padding: 0, marginBottom: 8 }}>
            Outlets
          </legend>
          {outlets.map(
            (o, index) =>
              !o.removed && (
                <div className="outlet-row" key={o.id ?? `new-${index}`}>
                  <input
                    className="input"
                    aria-label={`Outlet ${index + 1} name`}
                    value={o.name}
                    onChange={(e) => setOutlet(index, { name: e.target.value })}
                  />
                  <button
                    type="button"
                    className="btn btn-plain"
                    aria-label={`Remove outlet ${o.name}`}
                    onClick={() => (o.id ? setOutlet(index, { removed: true }) : setOutlets(outlets.filter((_, i) => i !== index)))}
                  >
                    Remove
                  </button>
                </div>
              ),
          )}
          <div className="outlet-row">
            <input
              className="input"
              aria-label="New outlet name"
              placeholder="Add an outlet"
              value={newOutlet}
              onChange={(e) => setNewOutlet(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addOutlet();
                }
              }}
            />
            <button type="button" className="btn btn-plain" onClick={addOutlet}>
              Add
            </button>
          </div>
          {errors.outlets && (
            <div className="field-error" role="alert">
              {errors.outlets}
            </div>
          )}
        </fieldset>

        {error && <Note tone="warning">{error}</Note>}

        {editing && (
          <button type="button" className="btn btn-danger" onClick={() => setConfirmDelete(true)} disabled={saving}>
            Delete this gym
          </button>
        )}
      </main>
      <div className="bottom">
        <div className="footer">
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : editing ? 'Save changes' : 'Save gym'}
          </button>
        </div>
      </div>
      <ConfirmDialog
        open={confirmDelete}
        title={editing ? `Delete ${editing.name}?` : 'Delete gym?'}
        message="This only works if it has no purchases or uses."
        confirmLabel="Delete gym"
        cancelLabel="Keep"
        busy={saving}
        onConfirm={confirmRemove}
        onCancel={() => setConfirmDelete(false)}
      />
    </form>
  );
}
