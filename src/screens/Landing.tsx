import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Note, TextField, friendlyError } from '../components/ui';
import type { Group } from '../core/ledger';
import type { DataApi } from '../data/api';

export function Landing({ api, localOnly }: { api: DataApi; localOnly: boolean }) {
  const [name, setName] = useState('');
  const [members, setMembers] = useState(['', '']);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<Group | null>(null);
  const [copied, setCopied] = useState(false);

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
      setCreated(await api.createGroup(name.trim(), names));
    } catch (e) {
      setError(friendlyError(e));
    }
    setSaving(false);
  }

  if (created) {
    const path = `/g/${created.share_token}`;
    const link = `${window.location.origin}${path}`;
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
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => navigator.clipboard.writeText(link).then(() => setCopied(true), () => setCopied(false))}
          >
            Copy link
          </button>
          {copied && <Note>Link copied.</Note>}
          <Link className="btn btn-primary" style={{ flexGrow: 0 }} to={path}>
            Open the group
          </Link>
        </main>
      </div>
    );
  }

  return (
    <form className="app" onSubmit={submit} noValidate>
      <header className="header">
        <div>
          <div className="eyebrow">Pass tracker</div>
          <h1>Start a group</h1>
        </div>
      </header>
      <main className="page form">
        <p className="muted">
          Keep track of shared multi-entry climbing passes: who bought them, who used them, what is left, and who owes
          whom. Already in a group? Open the link someone sent you.
        </p>
        {localOnly && (
          <Note tone="warning">
            Development mode: no server is configured, so groups are stored only in this browser.
          </Note>
        )}
        <TextField label="Group name" value={name} onChange={setName} error={errors.name} />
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
        {error && <Note tone="warning">{error}</Note>}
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
