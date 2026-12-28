import { useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Choice, HeaderLink, Note, Screen, SelectField, Stamp, TextField, friendlyError } from '../components/ui';
import { MAX_NOTE_LENGTH, MAX_PLACE_NAME_LENGTH } from '../data/api';
import { isISODate } from '../lib/dates';
import { describeSessionTime, isClockTime, resolveZone, timeZoneOptions } from '../lib/timezones';
import { useGroup } from '../state/GroupContext';
import { useToast } from '../state/ToastContext';

/** The "Gym" choice for a one-time place that is not a gym in Settings. */
export const ELSEWHERE = 'elsewhere';
/** The "Outlet" choice for "no particular outlet". */
const NO_OUTLET = '';

/** The start time a new session opens with: an evening climb. */
const DEFAULT_START = '19:00';

/** New session, and Edit session. */
export function SessionForm() {
  const { token, data, today, viewer, mutate, activeMembers, outletsOf, gym: gymById, gymColor, groupZone, deviceZone } = useGroup();
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const base = `/g/${token}`;
  const editing = id ? data.sessions.find((s) => s.id === id) : undefined;
  const back = editing ? `${base}/plan/session/${editing.id}` : `${base}/plan`;

  const [form, setForm] = useState(() => {
    if (editing) {
      return {
        where: editing.gym_id ?? ELSEWHERE,
        outletId: editing.outlet_id,
        placeName: editing.place_name ?? '',
        zone: resolveZone(editing.time_zone, groupZone),
        date: editing.session_date,
        start: editing.start_time ?? DEFAULT_START,
        end: editing.end_time ?? '',
        dayOnly: editing.start_time === null,
        note: editing.note ?? '',
        going: [] as string[],
      };
    }
    const wantedGym = params.get('gym');
    const wantedDate = params.get('date');
    return {
      where: wantedGym && gymById(wantedGym) ? wantedGym : data.gyms.length === 1 ? data.gyms[0].id : '',
      outletId: null as string | null,
      placeName: '',
      zone: groupZone,
      date: wantedDate && isISODate(wantedDate) ? wantedDate : today,
      start: DEFAULT_START,
      end: '',
      dayOnly: false,
      note: '',
      // Whoever plans it is going, unless they say otherwise.
      going: viewer ? [viewer.id] : [],
    };
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const { showToast } = useToast();

  if (id && !editing) {
    return (
      <Screen title="Session not found" base={base} action={<HeaderLink to={`${base}/plan`}>Back</HeaderLink>}>
        <p className="muted">This session no longer exists. Someone may have cancelled it.</p>
      </Screen>
    );
  }

  const { where, outletId, placeName, zone, date, start, end, dayOnly, note, going } = form;
  const elsewhere = where === ELSEWHERE;
  const gym = !elsewhere && where ? gymById(where) : undefined;
  const outlets = gym ? outletsOf(gym.id) : [];
  // The zone the times are in: the one-time place's own, or the gym's, or the group's.
  const placeZone = elsewhere ? zone : resolveZone(gym?.time_zone, groupZone);
  const timesValid = isISODate(date) && isClockTime(start) && (end === '' || (isClockTime(end) && end > start));
  const when = !dayOnly && timesValid ? describeSessionTime({ session_date: date, start_time: start, end_time: end || null }, placeZone, deviceZone) : null;

  const set = (change: Partial<typeof form>) => setForm((current) => ({ ...current, ...change }));
  const toggleGoing = (memberId: string) =>
    set({ going: going.includes(memberId) ? going.filter((m) => m !== memberId) : [...going, memberId] });

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found: Record<string, string> = {};
    if (!where) found.where = 'Choose a gym, or “Somewhere else”.';
    if (elsewhere && !placeName.trim()) found.placeName = 'Enter the name of the place.';
    if (!isISODate(date)) found.date = 'Enter the date.';
    if (!dayOnly) {
      if (!isClockTime(start)) found.start = 'Enter a start time, or choose “Just the day”.';
      else if (end !== '' && !isClockTime(end)) found.end = 'Enter the end time, or leave it blank.';
      else if (end !== '' && end <= start) found.end = 'The end time must be after the start time.';
    }
    setErrors(found);
    if (Object.keys(found).length > 0 || saving) return;

    setSaving(true);
    setError(null);
    try {
      const saved = await mutate((api, t) =>
        api.saveSession(t, {
          id: editing?.id,
          gym_id: elsewhere ? null : where,
          outlet_id: elsewhere ? null : outlets.some((o) => o.id === outletId) ? outletId : null,
          place_name: elsewhere ? placeName.trim() : null,
          time_zone: elsewhere ? zone : null,
          session_date: date,
          start_time: dayOnly ? null : start,
          end_time: dayOnly || end === '' ? null : end,
          note: note.trim() || null,
          ...(editing ? {} : { created_by: viewer?.id ?? null, going }),
        }),
      );
      showToast(editing ? 'Session updated' : 'Session planned');
      navigate(`${base}/plan/session/${saved.id}`);
    } catch (e) {
      setError(friendlyError(e));
      setSaving(false);
    }
  }

  return (
    <form className="app" onSubmit={submit} noValidate>
      <header className="header">
        <h1>{editing ? 'Edit session' : 'New session'}</h1>
        <HeaderLink to={back}>Cancel</HeaderLink>
      </header>
      <main className="page form">
        <div className="field">
          <Choice
            label="Gym"
            options={[
              ...data.gyms.map((g) => ({ value: g.id, label: g.name, color: gymColor(g.id) })),
              { value: ELSEWHERE, label: 'Somewhere else' },
            ]}
            value={where}
            onChange={(w) => set({ where: w, outletId: null })}
          />
          {errors.where && (
            <div className="field-error" role="alert">
              {errors.where}
            </div>
          )}
        </div>

        {elsewhere && (
          <>
            <div className="field">
              <TextField
                label="Place name"
                value={placeName}
                onChange={(p) => set({ placeName: p.slice(0, MAX_PLACE_NAME_LENGTH) })}
                error={errors.placeName}
                placeholder="e.g. B-Pump Ogikubo"
              />
              <p className="hint">Only for this session, for a visit while travelling. It is not added to your gyms, and no passes are logged for it.</p>
            </div>
            <SelectField label="Time zone" value={zone} onChange={(z) => set({ zone: z })} options={timeZoneOptions([zone])} />
          </>
        )}

        {outlets.length > 0 && (
          <Choice
            label="Outlet"
            options={[...outlets.map((o) => ({ value: o.id, label: o.name })), { value: NO_OUTLET, label: 'Not decided' }]}
            value={outlets.some((o) => o.id === outletId) ? outletId : NO_OUTLET}
            onChange={(o) => set({ outletId: o === NO_OUTLET ? null : o })}
          />
        )}

        <TextField label="Date" type="date" value={date} onChange={(d) => set({ date: d })} error={errors.date} />

        {!dayOnly && (
          <div className="two-col">
            <TextField label="Starts" type="time" value={start} onChange={(s) => set({ start: s })} error={errors.start} />
            <TextField label="Ends (optional)" type="time" value={end} onChange={(e) => set({ end: e })} error={errors.end} />
          </div>
        )}

        {when && (
          <div className="card time-note" role="status">
            <div className="time-note-head">
              <Stamp>{when.zoneLabel}</Stamp>
              <span className="time-note-time">{when.time}</span>
            </div>
            <div className="sub">
              Times are the {elsewhere ? 'place' : 'gym'}’s local time.{when.forYou ? ` ${when.forYou}` : ''}
            </div>
          </div>
        )}

        <div className="field">
          <div className="label" id="session-no-time">
            No time yet?
          </div>
          <button type="button" className="btn btn-dashed" aria-pressed={dayOnly} aria-describedby="session-no-time" onClick={() => set({ dayOnly: !dayOnly })}>
            Just the day, time to be decided
          </button>
          {dayOnly && <p className="hint">Saved with just the day. Tap again to set a time, or add one later with Edit session.</p>}
        </div>

        <div className="field">
          <label className="label" htmlFor="session-note">
            Note (optional)
          </label>
          <input
            id="session-note"
            className="input"
            maxLength={MAX_NOTE_LENGTH}
            placeholder="e.g. Meet at the station at 6:30"
            value={note}
            onChange={(e) => set({ note: e.target.value })}
          />
        </div>

        {!editing && (
          <div className="field">
            <div className="label" id="session-going">
              Who is going so far
            </div>
            <div className="choice choice-grid4" role="group" aria-labelledby="session-going">
              {activeMembers.map((m) => (
                <button key={m.id} type="button" className="chip chip-tile" aria-pressed={going.includes(m.id)} onClick={() => toggleGoing(m.id)}>
                  {m.name}
                </button>
              ))}
            </div>
            <p className="hint">
              {viewer && going.includes(viewer.id) ? 'You are marked as going. ' : ''}
              Others can answer for themselves later.
            </p>
          </div>
        )}

        {error && <Note tone="warning">{error}</Note>}
      </main>
      <div className="bottom">
        <div className="footer">
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : editing ? 'Save changes' : 'Save session'}
          </button>
        </div>
      </div>
    </form>
  );
}
