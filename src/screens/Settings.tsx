import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { CalendarFeed } from '../components/CalendarFeed';
import { gymStyle } from '../components/PunchCard';
import { Chevron, Choice, Note, Screen, SelectField, Stamp, TextField, friendlyError } from '../components/ui';
import { mainCurrencyLocked, type Member } from '../core/ledger';
import { buildCsv, buildSessionsCsv } from '../lib/csv';
import { CURRENCIES, currencyInfo, currencyLabel } from '../lib/currencies';
import { downloadFile } from '../lib/download';
import { THEME_OPTIONS, applyTheme, readThemeChoice, saveThemeChoice, type ThemeChoice } from '../lib/theme';
import { timeZoneOptions } from '../lib/timezones';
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
  const { token, data, today, viewer, outletsOf, gymColor, mutate, groupZone } = useGroup();
  const [editingMember, setEditingMember] = useState<string | 'new' | null>(null);
  const [currencyError, setCurrencyError] = useState<string | null>(null);
  const [currencySaving, setCurrencySaving] = useState(false);
  const mainCurrency = data.group.currency;
  const currencyLocked = mainCurrencyLocked(data);
  // The group's own code is always offered, even if it is not one the app lists.
  const currencyCodes = [...new Set([...CURRENCIES.map((c) => c.code), mainCurrency])];

  async function changeCurrency(code: string) {
    if (code === mainCurrency || currencySaving) return;
    setCurrencySaving(true);
    setCurrencyError(null);
    try {
      await mutate((api, t) => api.setGroupCurrency(t, code));
    } catch (e) {
      setCurrencyError(friendlyError(e));
    }
    setCurrencySaving(false);
  }
  const [zoneError, setZoneError] = useState<string | null>(null);
  const [zoneSaving, setZoneSaving] = useState(false);

  async function changeZone(zone: string) {
    if (zone === groupZone || zoneSaving) return;
    setZoneSaving(true);
    setZoneError(null);
    try {
      await mutate((api, t) => api.setGroupTimeZone(t, zone));
    } catch (e) {
      setZoneError(friendlyError(e));
    }
    setZoneSaving(false);
  }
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

  /** Hands the browser a CSV file to save. `suffix` goes after the group's name in the file name. */
  function download(csv: string, suffix = '') {
    downloadFile(csv, `pass-tracker-${data.group.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}${suffix}.csv`, 'text/csv;charset=utf-8');
  }

  // Two files, because the two kinds of row have nothing in common: purchases,
  // uses and repayments in one, planned sessions in the other.
  const exportCsv = () => download(buildCsv(data));
  const exportSessionsCsv = () => download(buildSessionsCsv(data, today), '-sessions');

  return (
    <Screen title="Settings" eyebrow={data.group.name} tab="settings" base={base}>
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
              <span>{m.name}</span>
              {m.id === viewer?.id && <span className="member-you-tag">you</span>}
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
            <span className="row-end">
              <span className="sub" style={{ whiteSpace: 'nowrap' }}>
                {g.currency && g.currency !== mainCurrency ? `${g.currency} · ` : ''}
                {g.default_validity_days ? `Valid ${g.default_validity_days} days` : 'No default validity'}
              </span>
              <Chevron />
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
        <div className="card-pad">
          <div className="row-title">
            Currency {currencyLocked && <Stamp outline>Locked</Stamp>}
          </div>
          <div className="sub">
            {currencyLocked
              ? `Locked to ${currencyInfo(mainCurrency).name} (${mainCurrency}) once prices or repayments exist.`
              : 'Default currency for this group; individual gyms can override it.'}
          </div>
          <SelectField
            label="Main currency"
            hideLabel
            value={mainCurrency}
            disabled={currencyLocked || currencySaving}
            onChange={changeCurrency}
            options={currencyCodes.map((code) => ({ value: code, label: currencyLabel(code) }))}
          />
          <details className="disclosure">
            <summary>How currency works</summary>
            <p className="sub">
              {currencyLocked
                ? `Prices or repayments are already recorded in ${currencyInfo(mainCurrency).name} (${mainCurrency}), so the group’s main currency can no longer be changed: that would change what people owe. A gym that charges another currency can have its own; open the gym above.`
                : 'The group’s main currency. Every gym uses it unless the gym is given its own. Amounts in different currencies are kept apart and never converted.'}
            </p>
          </details>
          {currencyError && <Note tone="warning">{currencyError}</Note>}
        </div>
        <div className="card-pad">
          <div className="row-title">Time zone</div>
          <div className="sub">Home time zone for planned sessions unless a gym sets its own.</div>
          <SelectField
            label="Group time zone"
            hideLabel
            value={groupZone}
            disabled={zoneSaving}
            onChange={changeZone}
            options={timeZoneOptions([groupZone])}
          />
          <details className="disclosure">
            <summary>About time zones</summary>
            <p className="sub">
              The group’s home time zone. Planned session times are in it, unless the gym has its own. Changing it changes how
              the times of sessions already planned convert for anyone in another zone.
            </p>
          </details>
          {zoneError && <Note tone="warning">{zoneError}</Note>}
        </div>
        <button type="button" className="link-row" onClick={exportCsv}>
          Export entries as CSV
        </button>
        <button type="button" className="link-row" onClick={exportSessionsCsv}>
          Export sessions as CSV
        </button>
      </div>

      <h2 className="section-title">Your calendar</h2>
      <div className="card card-list">
        <CalendarFeed />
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
