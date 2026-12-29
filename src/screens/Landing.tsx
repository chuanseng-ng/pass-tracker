import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { HoldMark, Note, SelectField, TextField, friendlyError } from '../components/ui';
import type { Group } from '../core/ledger';
import type { DataApi } from '../data/api';
import { CURRENCIES, DEFAULT_CURRENCY, currencyLabel } from '../lib/currencies';
import { forgetGroup, parseGroupLink, readRecentGroups } from '../lib/recentGroups';
import { deviceTimeZone } from '../lib/timezones';

export function Landing({ api }: { api: DataApi; localOnly?: boolean }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [recent, setRecent] = useState(() => readRecentGroups());
  const [pasted, setPasted] = useState('');
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [currency, setCurrency] = useState(DEFAULT_CURRENCY);
  const [members, setMembers] = useState(['', '']);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<Group | null>(null);
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const names = members.map((m) => m.trim()).filter(Boolean);
    const found: Record<string, string> = {};
    if (!name.trim()) found.name = 'Give the group a name.';
    if (names.length === 0) found.members = 'Add at least one person.';
    else if (new Set(names.map((n) => n.toLowerCase())).size !== names.length) found.members = 'Two people have the same name.';
    setErrors(found);
    if (Object.keys(found).length > 0 || saving) return;
    setSaving(true);
    setError(null);
    try {
      // The group's home time zone starts as this device's; it can be changed in Settings.
      setCreated(await api.createGroup(name.trim(), names, currency, deviceTimeZone()));
    } catch (e) {
      setError(friendlyError(e));
    }
    setSaving(false);
  }

  function openPasted() {
    const token = parseGroupLink(pasted);
    if (!token) {
      setPasteError('That doesn’t look like a group link. Paste the whole link someone sent you.');
      return;
    }
    navigate(`/g/${token}`);
  }

  function remove(token: string) {
    forgetGroup(token);
    setRecent(readRecentGroups());
  }

  // The installed app always starts at "/". Go straight back to the group this
  // device opened last. "/?start" (from Settings or the error screen) stays
  // here so another group can be opened or created.
  const stayHere = new URLSearchParams(location.search).has('start');
  if (location.pathname === '/' && !stayHere && !created && recent.length > 0) {
    return <Navigate to={`/g/${recent[0].token}`} replace />;
  }

  if (created) {
    const path = `/g/${created.share_token}`;
    const link = `${window.location.origin}${path}`;
    async function copyLink() {
      try {
        await navigator.clipboard.writeText(link);
        setCopied('yes');
      } catch {
        setCopied('failed');
      }
    }
    return (
      <div className="app">
        <header className="header">
          <h1>{created.name} is ready</h1>
        </header>
        <main className="page">
          <p>
            This is your group’s link. Send it to the others and keep it somewhere safe: it is the only way in, and anyone
            who has it can view and add entries.
          </p>
          <label className="visually-hidden" htmlFor="new-link">
            Group link
          </label>
          <input id="new-link" className="input" readOnly value={link} onFocus={(e) => e.target.select()} />
          <button type="button" className="btn btn-outline" onClick={copyLink}>
            Copy link
          </button>
          {copied === 'yes' && <Note>Link copied.</Note>}
          {copied === 'failed' && <Note tone="warning">Couldn’t copy automatically. Select the link above and copy it.</Note>}
          <Link className="btn btn-primary" style={{ flexGrow: 0 }} to={path}>
            Open the group
          </Link>
        </main>
      </div>
    );
  }

  const openLinkSection = (
    <section className="card card-pad" aria-labelledby="open-link">
      <h2 id="open-link" className="landing-heading">
        Open a group link
      </h2>
      <p className="sub">Already have a link from a friend? Paste it to jump straight in.</p>
      <label className="visually-hidden" htmlFor="paste-link">
        Group link
      </label>
      <input
        id="paste-link"
        className="input"
        placeholder="Paste the link someone sent you"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        value={pasted}
        onChange={(e) => {
          setPasted(e.target.value);
          setPasteError(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            openPasted();
          }
        }}
      />
      {pasteError && (
        <div className="field-error" role="alert">
          {pasteError}
        </div>
      )}
      <button type="button" className="btn btn-outline" onClick={openPasted}>
        Open group
      </button>
    </section>
  );

  const createGroupSection = (
    <section className="field" aria-labelledby="start-new-group">
      <h2 id="start-new-group" className="landing-heading">
        Start a new group
      </h2>
      <TextField label="Group name" placeholder="e.g. Weekend Climbers" value={name} onChange={setName} error={errors.name} />
      <fieldset className="field" style={{ border: 0, margin: 0, padding: 0 }}>
        <legend className="label" style={{ padding: 0, marginBottom: 8 }}>
          Who is in it?
        </legend>
        {members.map((member, index) => (
          <input
            key={index}
            className="input"
            aria-label={`Person ${index + 1}`}
            placeholder={`Person ${index + 1}`}
            value={member}
            onChange={(e) => setMembers(members.map((m, i) => (i === index ? e.target.value : m)))}
          />
        ))}
        <button type="button" className="btn btn-dashed" onClick={() => setMembers([...members, ''])}>
          Add another person
        </button>
        {errors.members && (
          <div className="field-error" role="alert">
            {errors.members}
          </div>
        )}
        <p className="hint">You can add, rename or deactivate people later in Settings.</p>
      </fieldset>
      <div className="field">
        <SelectField
          label="Main currency"
          value={currency}
          onChange={setCurrency}
          options={CURRENCIES.map((c) => ({ value: c.code, label: currencyLabel(c.code) }))}
        />
        <p className="hint">
          What your passes are usually paid in. A gym abroad can be given its own currency later, in Settings.
        </p>
      </div>
      {error && <Note tone="warning">{error}</Note>}
    </section>
  );

  return (
    <form className="app" onSubmit={submit} noValidate>
      <header className="header">
        <div className="header-title">
          <HoldMark />
          <div>
            <div className="eyebrow">Pass tracker</div>
            <h1>{recent.length > 0 ? 'Your groups' : 'Start a group'}</h1>
          </div>
        </div>
      </header>
      <main className="page form">
        <p className="muted">
          Keep track of shared multi-entry climbing passes: who bought them, who used them, what is left, and who owes
          whom.
        </p>
        {recent.length > 0 && (
          <section className="field" aria-labelledby="recent-groups">
            <h2 id="recent-groups" className="landing-heading">
              Your groups on this device
            </h2>
            <div className="card card-list">
              {recent.map((g) => (
                <div className="setting-row" key={g.token}>
                  <Link className="row-title" to={`/g/${g.token}`}>
                    {g.name}
                  </Link>
                  <button type="button" className="btn btn-dashed pill-button" aria-label={`Remove ${g.name} from this device`} onClick={() => remove(g.token)}>
                    Remove
                  </button>
                </div>
              ))}
            </div>
            <p className="hint">Remove only takes a group off this device’s list. The group and its entries are not deleted.</p>
          </section>
        )}
        {recent.length > 0 ? (
          <>
            {openLinkSection}
            {createGroupSection}
          </>
        ) : (
          <>
            {createGroupSection}
            {openLinkSection}
          </>
        )}
      </main>
      <div className="bottom">
        <div className="footer">
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Creating…' : 'Create group'}
          </button>
        </div>
      </div>
    </form>
  );
}
