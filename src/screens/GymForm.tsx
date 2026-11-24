import { useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { HeaderLink, Note, Screen, TextField, friendlyError } from '../components/ui';
import { useGroup } from '../state/GroupContext';

interface OutletDraft {
  /** Missing for an outlet that has not been saved yet. */
  id?: string;
  name: string;
  removed?: boolean;
}

export function GymForm() {
  const { token, mutate, gym: gymById, outletsOf } = useGroup();
  const { id } = useParams();
  const navigate = useNavigate();
  const base = `/g/${token}`;
  const editing = id ? gymById(id) : undefined;

  const [name, setName] = useState(editing?.name ?? '');
  const [days, setDays] = useState(editing?.default_validity_days ? String(editing.default_validity_days) : '');
  const [outlets, setOutlets] = useState<OutletDraft[]>(() => (editing ? outletsOf(editing.id).map((o) => ({ id: o.id, name: o.name })) : []));
  const [newOutlet, setNewOutlet] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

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
    const kept = [...outlets.filter((o) => !o.removed), ...(newOutlet.trim() ? [{ name: newOutlet.trim() }] : [])];
    if (kept.some((o) => !o.name.trim())) found.outlets = 'Outlet names can’t be blank. Remove the outlet instead.';
    else if (new Set(kept.map((o) => o.name.trim().toLowerCase())).size !== kept.length) found.outlets = 'Two outlets have the same name.';
    setErrors(found);
    if (Object.keys(found).length > 0 || saving) return;

    setSaving(true);
    setError(null);
    try {
      await mutate(async (api, t) => {
        const gym = await api.saveGym(t, { id: editing?.id, name: name.trim(), default_validity_days: daysNumber });
        const before = new Map((editing ? outletsOf(editing.id) : []).map((o) => [o.id, o.name]));
        // Removals first, so a freed-up name can be reused in the same save.
        for (const o of outlets) if (o.id && o.removed) await api.deleteOutlet(t, o.id);
        for (const o of kept as OutletDraft[]) {
          if (!o.id) await api.saveOutlet(t, { gym_id: gym.id, name: o.name.trim() });
          else if (before.get(o.id) !== o.name.trim()) await api.saveOutlet(t, { id: o.id, gym_id: gym.id, name: o.name.trim() });
        }
      });
      navigate(`${base}/settings`);
    } catch (e) {
      setError(friendlyError(e));
      setSaving(false);
    }
  }

  async function remove() {
    if (!editing || !window.confirm(`Delete ${editing.name}? This only works if it has no purchases or uses.`)) return;
    setSaving(true);
    try {
      await mutate((api, t) => api.deleteGym(t, editing.id));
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
          <button type="button" className="btn btn-danger" onClick={remove} disabled={saving}>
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
    </form>
  );
}
