import { useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { GymChoice } from '../components/GymChoice';
import { PunchHoles, gymStyle } from '../components/PunchCard';
import { Choice, HeaderLink, Note, Screen, TextField, friendlyError } from '../components/ui';
import { balanceFor, computeLedger, previewUse, type Ledger, type UsePreview } from '../core/ledger';
import { MAX_NOTE_LENGTH } from '../data/api';
import { formatDate, isISODate, plural } from '../lib/dates';
import { joinList } from '../lib/format';
import { formatMoney } from '../lib/money';
import { useGroup } from '../state/GroupContext';
import { useToast } from '../state/ToastContext';

/**
 * The form's value for "not in the group", saved as null. Under "Who climbed"
 * it is someone who is not a member (used_by_id); under "Whose pass" it is a
 * pass the group does not track (owner_id), which records the visit only.
 * Never both at once.
 */
export const OUTSIDE = 'outside';

/** One-tap starting points for the comment; each can be edited after tapping. */
export const COMMENT_SUGGESTIONS = ['Sold', 'Gifted', 'Guest'];

/** The live note under the form: what saving this use would mean. */
export function describeUse(
  preview: UsePreview,
  f: { owner: string; climber: string; gym: string; count: number; date: string; sameMember: boolean; outside?: boolean },
): { tone: 'info' | 'warning'; text: string } {
  // The amount is in the gym's currency, which the preview carries.
  const cost = formatMoney(preview.costCents, preview.currency);
  if (preview.ownShortfall > 0) {
    const has =
      preview.drawn === 0
        ? `${f.owner} has no ${f.gym} passes available on ${formatDate(f.date)}`
        : `${f.owner} has only ${plural(preview.drawn, `${f.gym} pass`)} available on ${formatDate(f.date)}`;
    return {
      tone: 'warning',
      text: `${has}, so ${plural(f.count, 'pass')} can’t be logged. Lower the count, pick another pass, or add a purchase first.`,
    };
  }
  if (preview.otherShortfall > 0) {
    return {
      tone: 'warning',
      text: `Logging this on ${formatDate(f.date)} would leave a later use ${plural(preview.otherShortfall, 'pass')} short. Check the date, or add a purchase first.`,
    };
  }
  if (f.outside) {
    return {
      tone: 'info',
      text: `${plural(f.count, 'pass')} will come off ${f.owner}’s balance. Nobody in the group owes anything, because the person is outside the group.`,
    };
  }
  if (f.sameMember) {
    return { tone: 'info', text: `${f.owner} is using their own ${f.count === 1 ? 'pass' : 'passes'}. Nobody owes anything.` };
  }
  const these = f.count === 1 ? 'this pass' : `these ${f.count} passes`;
  if (preview.unpricedPasses === 0) {
    return { tone: 'info', text: `${f.climber} will owe ${f.owner} ${cost} for ${these}.` };
  }
  if (preview.unpricedPasses === f.count) {
    return {
      tone: 'warning',
      text: `${f.climber} will owe ${f.owner} for ${these}, but the price of that batch isn’t set yet, so the amount can’t be worked out. Set it later from Settle up.`,
    };
  }
  return {
    tone: 'warning',
    text: `${f.climber} will owe ${f.owner} ${cost} for ${plural(f.count - preview.unpricedPasses, 'pass')}. The other ${plural(preview.unpricedPasses, 'pass')} come from a batch with no price set yet.`,
  };
}

export function UseForm() {
  const { token, data, ledger, today, viewer, mutate, activeMembers, outletsOf, memberName, gymName, gymColor, sessionPlace } = useGroup();
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const base = `/g/${token}`;
  const editing = id ? data.uses.find((u) => u.id === id) : undefined;
  // Opened from a planned session ("Log use"): the new use is linked to it and saving returns there.
  const fromSession = editing ? undefined : data.sessions.find((s) => s.id === params.get('session') && s.gym_id !== null);
  // The session this use belongs to: the one it is being logged from, or the one an existing use already has.
  const session = fromSession ?? data.sessions.find((s) => s.id === editing?.session_id);
  const sessionLink = fromSession ? `${base}/plan/session/${fromSession.id}` : null;

  // When editing, balances are shown as if this use had not happened yet.
  const baseLedger: Ledger = useMemo(
    () => (editing ? computeLedger({ ...data, uses: data.uses.filter((u) => u.id !== editing.id) }, today) : ledger),
    [data, editing, ledger, today],
  );
  const remaining = (memberId: string, gymId: string) => balanceFor(baseLedger, memberId, gymId).remaining;
  const holders = (gymId: string) => data.members.filter((m) => remaining(m.id, gymId) > 0);
  /** Keep the wanted owner if they hold passes here; otherwise fall back to the viewer, a sole holder, or nobody. */
  const ownerFor = (gymId: string, wanted: string | null | undefined): string => {
    if (wanted === OUTSIDE) return OUTSIDE;
    const ids = holders(gymId).map((m) => m.id);
    if (wanted && ids.includes(wanted)) return wanted;
    if (viewer && ids.includes(viewer.id)) return viewer.id;
    return ids.length === 1 ? ids[0] : '';
  };
  const outletFor = (gymId: string, wanted: string | null | undefined): string | null => {
    const outlets = outletsOf(gymId);
    if (wanted && outlets.some((o) => o.id === wanted)) return wanted;
    return outlets.length === 1 ? outlets[0].id : null;
  };

  const [form, setForm] = useState(() => {
    if (editing) {
      return {
        gymId: editing.gym_id,
        outletId: editing.outlet_id,
        ownerId: editing.owner_id ?? OUTSIDE,
        climberId: editing.used_by_id ?? OUTSIDE,
        count: editing.pass_count,
        date: editing.used_on,
        comment: editing.note ?? '',
      };
    }
    // Pre-fill from this person's most recent entry.
    const last = viewer
      ? [...data.uses].filter((u) => u.used_by_id === viewer.id).sort((a, b) => (a.created_at < b.created_at ? -1 : 1)).at(-1)
      : undefined;
    const anyGymWithPasses = data.gyms.find((g) => viewer && remaining(viewer.id, g.id) > 0) ?? data.gyms.find((g) => holders(g.id).length > 0);
    const gymId = params.get('gym') ?? last?.gym_id ?? anyGymWithPasses?.id ?? data.gyms[0]?.id ?? '';
    const climberId = params.get('climber') ?? viewer?.id ?? '';
    // A link cannot ask for an outside pass and an outside climber together.
    const wantedOwner = params.get('owner') === OUTSIDE && climberId === OUTSIDE ? null : (params.get('owner') ?? last?.owner_id);
    return {
      gymId,
      outletId: outletFor(gymId, params.get('outlet') ?? (last?.gym_id === gymId ? last.outlet_id : null)),
      ownerId: ownerFor(gymId, wantedOwner),
      climberId,
      count: Math.max(1, Number(params.get('count')) || 1),
      date: params.get('date') ?? today,
      comment: '',
    };
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { showToast } = useToast();
  const commentBox = useRef<HTMLInputElement>(null);

  /** Fills the comment with a suggestion and leaves the cursor after it, ready to add detail. */
  function suggest(text: string) {
    setForm((current) => ({ ...current, comment: text }));
    requestAnimationFrame(() => {
      const box = commentBox.current;
      if (!box) return;
      box.focus();
      box.setSelectionRange(box.value.length, box.value.length);
    });
  }

  const { gymId, outletId, ownerId, climberId, count, date, comment } = form;
  const outside = climberId === OUTSIDE;
  const usedById = outside ? null : climberId;
  /** A pass from outside the group: the visit is recorded and nothing else changes. */
  const ownPass = ownerId === OUTSIDE;
  const dateOk = isISODate(date);
  const ready = Boolean(gymId && ownerId && climberId && dateOk);
  const missingEntry = Boolean(id && !editing);
  const preview = useMemo(
    () =>
      !missingEntry && ready && !ownPass
        ? previewUse(data, { id: editing?.id, gym_id: gymId, owner_id: ownerId, used_by_id: usedById, used_on: date, pass_count: count }, today)
        : null,
    [missingEntry, ready, ownPass, data, editing?.id, gymId, ownerId, usedById, date, count, today],
  );

  if (missingEntry) {
    return (
      <Screen title="Entry not found" base={base} action={<HeaderLink to={`${base}/history`}>Back</HeaderLink>}>
        <p className="muted">This use no longer exists. Someone may have deleted it.</p>
      </Screen>
    );
  }

  const owners = holders(gymId);
  const withoutPasses = activeMembers.filter((m) => !owners.some((o) => o.id === m.id));
  const climbers = data.members.filter((m) => m.active || m.id === climberId);
  const note = ownPass
    ? ready
      ? {
          tone: 'info' as const,
          text: `This records ${memberName(climberId)}’s visit to ${gymName(gymId)}. No pass comes off anyone’s balance and nobody owes anything.`,
        }
      : null
    : preview &&
      describeUse(preview, {
      owner: memberName(ownerId),
      climber: outside ? 'Someone outside the group' : memberName(climberId),
      gym: gymName(gymId),
      count,
      date,
        sameMember: ownerId === climberId,
        outside,
      });

  const missing = !gymId
    ? 'Choose a gym.'
    : !ownerId
      ? owners.length === 0
        ? `Nobody has ${gymName(gymId)} passes right now. Add a purchase first, or choose Outside the group for a pass the group does not track.`
        : 'Choose whose pass was used.'
      : !climberId
        ? 'Choose who climbed.'
        : !dateOk
          ? 'Enter the date.'
          : null;
  const canSave = ready && (ownPass || preview?.ok === true) && !saving;

  const purchaseLink =
    `${base}/purchase?` +
    new URLSearchParams({
      return: 'use',
      gym: gymId,
      ...(outletId ? { outlet: outletId } : {}),
      ...(climberId ? { climber: climberId } : {}),
      count: String(count),
      date,
      ...(fromSession ? { session: fromSession.id } : {}),
    }).toString();

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!canSave) return;
    setSaving(true);
    setError(null);
    try {
      await mutate((api, t) =>
        api.saveUse(t, {
          id: editing?.id,
          gym_id: gymId,
          outlet_id: outletId,
          owner_id: ownPass ? null : ownerId,
          used_by_id: usedById,
          used_on: date,
          // An outside pass is one visit; it takes no passes from anyone.
          pass_count: ownPass ? 1 : count,
          note: comment.trim() || null,
          // A use only belongs to a session at its own gym.
          session_id: session && session.gym_id === gymId ? session.id : null,
        }),
      );
      showToast(editing ? 'Use updated' : ownPass ? `Logged visit at ${gymName(gymId)}` : `Logged ${plural(count, 'pass')} at ${gymName(gymId)}`);
      navigate(sessionLink ?? (editing ? `${base}/history` : base));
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
      await mutate((api, t) => api.deleteUse(t, editing.id));
      showToast('Use deleted');
      navigate(`${base}/history`);
    } catch (e) {
      setError(friendlyError(e));
      setSaving(false);
    }
  }

  return (
    <form className="app" onSubmit={submit} noValidate>
      <header className="header">
        <h1>{editing ? 'Edit use' : 'Log a use'}</h1>
        <HeaderLink to={sessionLink ?? (editing ? `${base}/history` : base)}>Cancel</HeaderLink>
      </header>
      <main className="page form">
        <GymChoice
          gyms={data.gyms}
          value={gymId}
          first={(g) => holders(g).length > 0}
          onChange={(g) => setForm({ ...form, gymId: g, outletId: outletFor(g, null), ownerId: ownerFor(g, ownerId) })}
        />

        {outletsOf(gymId).length > 0 && (
          <Choice
            label="Outlet"
            options={outletsOf(gymId).map((o) => ({ value: o.id, label: o.name }))}
            value={outletId}
            onChange={(o) => setForm({ ...form, outletId: o })}
          />
        )}

        <div className="field">
          <div className="label" id="owner-label">
            Whose pass
          </div>
          {owners.length === 0 && gymId && <p className="hint">Nobody has {gymName(gymId)} passes right now.</p>}
          {(owners.length > 0 || (gymId && !outside)) && (
            <div className="owner-choice gymc" style={gymStyle(gymColor(gymId))} role="radiogroup" aria-labelledby="owner-label">
              {owners.map((m) => {
                const balance = balanceFor(baseLedger, m.id, gymId);
                const label = `${m.name} · ${balance.remaining} left`;
                // The chosen owner is drawn as their ticket, with the passes about to be used ringed.
                return m.id === ownerId ? (
                  <button key={m.id} type="button" role="radio" aria-checked="true" aria-label={label} className="owner-ticket">
                    <span className="owner-ticket-head">
                      <span className="owner-ticket-name">{m.name}</span>
                      <span className="sub">{balance.remaining} left</span>
                    </span>
                    <span className="ticket-holes">
                      <PunchHoles total={balance.validTotal} left={balance.remaining} next={count} />
                    </span>
                  </button>
                ) : (
                  <button
                    key={m.id}
                    type="button"
                    role="radio"
                    aria-checked="false"
                    className="chip chip-tile"
                    onClick={() => setForm({ ...form, ownerId: m.id })}
                  >
                    {label}
                  </button>
                );
              })}
              {/* Not offered while the climber is outside the group: a use has to involve a member. */}
              {!outside && (
                <button
                  type="button"
                  role="radio"
                  aria-checked={ownPass}
                  // Named apart from "Outside the group" under Who climbed.
                  aria-label="Outside the group pass"
                  className="chip chip-tile"
                  onClick={() => setForm({ ...form, ownerId: OUTSIDE })}
                >
                  Outside the group
                </button>
              )}
            </div>
          )}
          {ownPass && (
            <p className="hint">
              For a visit on a day pass, a membership or any pass the group does not track. It records who climbed where and takes no pass
              from anyone.
            </p>
          )}
          {gymId && !editing && (
            <>
              <Link className="btn btn-dashed" to={purchaseLink}>
                New purchase: buy passes and use them now
              </Link>
              {withoutPasses.length > 0 && owners.length > 0 && (
                <p className="hint">
                  {joinList(withoutPasses.map((m) => m.name))} {withoutPasses.length === 1 ? 'has' : 'have'} no{' '}
                  {gymName(gymId)} passes. A new purchase returns here with the buyer selected.
                </p>
              )}
            </>
          )}
        </div>

        <Choice
          label="Who climbed"
          layout="grid4"
          // With a pass from outside the group, the climber has to be a member.
          options={[
            ...climbers.map((m) => ({ value: m.id, label: m.name })),
            ...(ownPass ? [] : [{ value: OUTSIDE, label: 'Outside the group', fullWidth: true }]),
          ]}
          value={climberId}
          onChange={(c) => setForm({ ...form, climberId: c })}
        />
        {outside && (
          <p className="hint">For a pass sold or given to someone who isn’t in the group. Add a comment below to say what happened.</p>
        )}

        <div className="two-col">
          {!ownPass && (
            <div className="field">
              <div className="label" id="passes-label">
                Passes
              </div>
              <div className="stepper" role="group" aria-labelledby="passes-label">
                <button type="button" aria-label="One fewer pass" disabled={count <= 1} onClick={() => setForm({ ...form, count: count - 1 })}>
                  −
                </button>
                <span className="stepper-value" aria-live="polite">
                  {count}
                </span>
                <button type="button" aria-label="One more pass" onClick={() => setForm({ ...form, count: count + 1 })}>
                  +
                </button>
              </div>
            </div>
          )}
          <TextField label="Date" type="date" value={date} onChange={(d) => setForm({ ...form, date: d })} />
        </div>

        <div className="field">
          <label className="label" htmlFor="use-comment">
            Comment (optional)
          </label>
          <input
            id="use-comment"
            ref={commentBox}
            className="input"
            maxLength={MAX_NOTE_LENGTH}
            placeholder="e.g. Sold to a friend"
            value={comment}
            onChange={(e) => setForm({ ...form, comment: e.target.value })}
          />
          <div className="choice choice-pills" role="group" aria-label="Comment suggestions">
            {COMMENT_SUGGESTIONS.map((s) => (
              <button key={s} type="button" className="chip" onClick={() => suggest(s)}>
                {s}
              </button>
            ))}
          </div>
          <p className="hint">A comment is only a note. It doesn’t change balances or what anyone owes.</p>
        </div>

        {session && (
          <p className="hint">
            {session.gym_id === gymId
              ? `Part of the session planned at ${sessionPlace(session)} on ${formatDate(session.session_date)}.`
              : `This use was part of the session at ${sessionPlace(session)} on ${formatDate(session.session_date)}. At another gym, it is saved on its own.`}
          </p>
        )}

        {note && <Note tone={note.tone}>{note.text}</Note>}
        {!note && missing && <Note tone="warning">{missing}</Note>}
        {error && <Note tone="warning">{error}</Note>}

        {editing && (
          <button type="button" className="btn btn-danger" onClick={() => setConfirmDelete(true)} disabled={saving}>
            Delete this use
          </button>
        )}
      </main>
      <div className="bottom">
        <div className="footer">
          <button type="submit" className="btn btn-primary" aria-disabled={!canSave}>
            {saving ? 'Saving…' : editing ? 'Save changes' : 'Save use'}
          </button>
        </div>
      </div>
      <ConfirmDialog
        open={confirmDelete}
        title="Delete this use?"
        message="Balances and amounts owed will be recalculated."
        confirmLabel="Delete use"
        cancelLabel="Keep"
        busy={saving}
        onConfirm={confirmRemove}
        onCancel={() => setConfirmDelete(false)}
      />
    </form>
  );
}
