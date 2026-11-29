import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { gymStyle } from '../components/PunchCard';
import { Choice, Note, Screen, TextField, friendlyError } from '../components/ui';
import type { Member } from '../core/ledger';
import { buildCsv } from '../lib/csv';
import { THEME_OPTIONS, applyTheme, readThemeChoice, saveThemeChoice, type ThemeChoice } from '../lib/theme';
import { useGroup } from '../state/GroupContext';

const GYMS_SHOWN = 3;

function MemberEditor({ member, onClose }: { member: Member | null; onClose: () => void }) {
  const { mutate } = useGroup();
  const [name, setName] = useState(member?.name ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save(event: FormEvent, active?: boolean) {
    event.preventDefault();
    if (!name.trim()) {
      setError('Enter a name.');
      return;
    }
    setSaving(true);
    try {
      await mutate((api, t) => api.saveMember(t, { id: member?.id, name: name.trim(), active: active ?? member?.active ?? true }));
      onClose();
    } catch (e) {
      setError(friendlyError(e));
      setSaving(false);
    }
  }

  return (
    <form className="inline-form" onSubmit={save}>
      <TextField label={member ? `Rename ${member.name}` : 'New member’s name'} value={name} onChange={setName} error={error} />
      <div className="inline-actions">
        <button type="submit" className="btn btn-outline" disabled={saving}>
          {member ? 'Save name' : 'Add member'}
        </button>
        {member && (
          <button type="button" className="btn btn-plain" disabled={saving} onClick={(e) => save(e, !member.active)}>
            {member.active ? 'Deactivate' : 'Reactivate'}
          </button>
        )}
        <button type="button" className="btn btn-plain" onClick={onClose}>
          Cancel
        </button>
      </div>
      {member?.active && (
        <p className="hint">Deactivating hides {member.name} from the pickers. Their history and anything owed stay.</p>
      )}
    </form>
  );
}

export function Settings() {
  const { token, data, viewer, outletsOf, gymColor } = useGroup();
  const [editingMember, setEditingMember] = useState<string | 'new' | null>(null);
  const [theme, setTheme] = useState<ThemeChoice>(() => readThemeChoice());

  function changeTheme(value: string) {
    const choice = THEME_OPTIONS.find((o) => o.value === value)?.value ?? 'system';
    setTheme(choice);
    saveThemeChoice(choice);
    applyTheme(choice);
  }
  const [showAllGyms, setShowAllGyms] = useState(false);
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null);
  const base = `/g/${token}`;
  const shareLink = `${window.location.origin}${base}`;
  const gyms = showAllGyms ? data.gyms : data.gyms.slice(0, GYMS_SHOWN);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(shareLink);
      setCopied('yes');
    } catch {
      setCopied('failed');
    }
  }

  function exportCsv() {
    const blob = new Blob([buildCsv(data)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `pass-tracker-${data.group.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <Screen title="Settings" tab="settings" base={base}>
      <h2>Members</h2>
      <div className="card card-list">
        <div className="member-chips">
          {data.members.map((m) => (
            <button
              key={m.id}
              type="button"
              className={`member-chip${m.id === viewer?.id ? ' member-chip-you' : ''}${m.active ? '' : ' member-chip-inactive'}`}
              aria-expanded={editingMember === m.id}
              aria-label={`${m.name}${m.id === viewer?.id ? ' (you)' : ''}${m.active ? '' : ' (inactive)'}: edit`}
              onClick={() => setEditingMember(editingMember === m.id ? null : m.id)}
            >
              {m.name}
              {m.id === viewer?.id && ' (you)'}
            </button>
          ))}
          <button type="button" className="btn btn-dashed pill-button" onClick={() => setEditingMember(editingMember === 'new' ? null : 'new')}>
            Add member
          </button>
        </div>
        {editingMember && (
          <MemberEditor
            key={editingMember}
            member={editingMember === 'new' ? null : (data.members.find((m) => m.id === editingMember) ?? null)}
            onClose={() => setEditingMember(null)}
          />
        )}
      </div>
      <p className="hint">Tap a name to rename or deactivate. Crossed-out names are inactive.</p>

      <h2 className="section-title">Gyms</h2>
      <div className="card card-list">
        {gyms.map((g) => (
          <Link className="row" key={g.id} to={`${base}/settings/gym/${g.id}`} style={{ minHeight: 60 }}>
            <span className="row-lead gymc" style={gymStyle(gymColor(g.id))}>
              <span className="dot" aria-hidden="true" />
              <span className="row-text">
                <span className="row-title">{g.name}</span>
                <span className="sub">{outletsOf(g.id).map((o) => o.name).join(', ') || 'No outlets'}</span>
              </span>
            </span>
            <span className="sub" style={{ whiteSpace: 'nowrap' }}>
              {g.default_validity_days ? `Valid ${g.default_validity_days} days` : 'No default validity'}
            </span>
          </Link>
        ))}
        {data.gyms.length > GYMS_SHOWN && (
          <button type="button" className="link-row" aria-expanded={showAllGyms} onClick={() => setShowAllGyms(!showAllGyms)}>
            {showAllGyms ? 'Show fewer gyms' : `Show ${data.gyms.length - GYMS_SHOWN} more gyms`}
          </button>
        )}
        <Link className="link-row" to={`${base}/settings/gym/new`}>
          Add a gym
        </Link>
      </div>

      <h2 className="section-title">Group</h2>
      <div className="card card-list">
        <div className="card-pad">
          <div className="row-title">Share link</div>
          <div className="sub">Anyone with this link can view and add entries.</div>
          <label className="visually-hidden" htmlFor="share-link">
            Share link
          </label>
          <input id="share-link" className="input" readOnly value={shareLink} onFocus={(e) => e.target.select()} />
          <button type="button" className="btn btn-outline" onClick={copyLink}>
            Copy link
          </button>
          {copied === 'yes' && <Note>Link copied.</Note>}
          {copied === 'failed' && <Note tone="warning">Couldn’t copy automatically. Select the link above and copy it.</Note>}
        </div>
        <div className="setting-row">
          <div className="row-title">Currency</div>
          <div className="muted">{data.group.currency}</div>
        </div>
        <button type="button" className="link-row" onClick={exportCsv}>
          Export everything as CSV
        </button>
      </div>

      <h2 className="section-title">This device</h2>
      <div className="card card-list">
        <div className="card-pad">
          <Choice label="Appearance" options={THEME_OPTIONS} value={theme} onChange={changeTheme} layout="grid3" />
          <div className="sub">System follows your phone or computer setting. Saved on this device only.</div>
        </div>
        <Link className="link-row" to="/?start">
          Switch group or start a new one
        </Link>
      </div>
    </Screen>
  );
}
