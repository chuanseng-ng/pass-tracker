import type { Group, GroupData, Gym, Member, Outlet, Purchase, Repayment, Session, Use } from '../core/ledger';
import type { DataApi, RpcCaller } from './api';

/**
 * DataApi on top of the Postgres functions in supabase/migrations.
 * `rpc` decides how the function is reached (Supabase API or direct SQL).
 */
export function createRpcAdapter(rpc: RpcCaller): DataApi {
  const call = <T>(fn: string, args: Record<string, unknown>) => rpc(fn, args) as Promise<T>;
  const remove = (fn: string) => async (token: string, id: string) => {
    await rpc(fn, { p_token: token, p_id: id });
  };

  // For the optional currency of a gym or repayment the functions read
  // "not sent" (null) as "keep what is stored" and a blank as "the group's
  // main currency", so that calls from an older copy of the app, which never
  // send it, cannot reset a currency.
  const currencyArg = (currency: string | null | undefined) => (currency === undefined ? null : (currency ?? ''));

  // The same convention for a gym's time zone and a use's session: "not sent"
  // (null) keeps what is stored, a blank means none.
  const keepOrSet = (value: string | null | undefined) => (value === undefined ? null : (value ?? ''));

  return {
    createGroup: (name, memberNames, currency, timeZone) =>
      call<Group>('create_group', {
        p_name: name,
        p_member_names: memberNames,
        p_currency: currency ?? null,
        p_time_zone: timeZone ?? null,
      }),
    // A database that has not had the sessions migration yet returns neither list.
    getGroupData: async (token) => {
      const data = await call<GroupData>('get_group_data', { p_token: token });
      return { ...data, sessions: data.sessions ?? [], session_attendees: data.session_attendees ?? [] };
    },
    setGroupCurrency: (token, currency) => call<Group>('set_group_currency', { p_token: token, p_currency: currency }),
    setGroupTimeZone: (token, timeZone) => call<Group>('set_group_time_zone', { p_token: token, p_time_zone: timeZone }),

    saveMember: (token, m) =>
      call<Member>('save_member', { p_token: token, p_id: m.id ?? null, p_name: m.name, p_active: m.active ?? null }),
    deleteMember: remove('delete_member'),

    saveGym: (token, g) =>
      call<Gym>('save_gym', {
        p_token: token,
        p_id: g.id ?? null,
        p_name: g.name,
        p_default_validity_days: g.default_validity_days,
        p_color: g.color ?? null,
        p_currency: currencyArg(g.currency),
        p_time_zone: keepOrSet(g.time_zone),
      }),
    deleteGym: remove('delete_gym'),

    saveOutlet: (token, o) =>
      call<Outlet>('save_outlet', { p_token: token, p_id: o.id ?? null, p_gym_id: o.gym_id, p_name: o.name }),
    deleteOutlet: remove('delete_outlet'),

    savePurchase: (token, p) =>
      call<Purchase>('save_purchase', {
        p_token: token,
        p_id: p.id ?? null,
        p_gym_id: p.gym_id,
        p_outlet_id: p.outlet_id,
        p_owner_id: p.owner_id,
        p_purchased_on: p.purchased_on,
        p_pass_count: p.pass_count,
        p_total_price_cents: p.total_price_cents,
        p_expires_on: p.expires_on,
      }),
    deletePurchase: remove('delete_purchase'),

    saveUse: (token, u) =>
      call<Use>('save_use', {
        p_token: token,
        p_id: u.id ?? null,
        p_gym_id: u.gym_id,
        p_outlet_id: u.outlet_id,
        p_owner_id: u.owner_id,
        p_used_by_id: u.used_by_id,
        p_used_on: u.used_on,
        p_pass_count: u.pass_count,
        p_note: u.note ?? null,
        p_session_id: keepOrSet(u.session_id),
      }),
    deleteUse: remove('delete_use'),

    saveRepayment: (token, r) =>
      call<Repayment>('save_repayment', {
        p_token: token,
        p_id: r.id ?? null,
        p_from_member_id: r.from_member_id,
        p_to_member_id: r.to_member_id,
        p_amount_cents: r.amount_cents,
        p_paid_on: r.paid_on,
        p_currency: currencyArg(r.currency),
      }),
    deleteRepayment: remove('delete_repayment'),

    saveSession: (token, s) =>
      call<Session>('save_session', {
        p_token: token,
        p_id: s.id ?? null,
        p_gym_id: s.gym_id,
        p_outlet_id: s.outlet_id,
        p_place_name: s.place_name,
        p_time_zone: s.time_zone,
        p_session_date: s.session_date,
        p_start_time: s.start_time,
        p_end_time: s.end_time,
        p_note: s.note,
        p_created_by: s.created_by ?? null,
        p_going: s.going ?? null,
      }),
    deleteSession: remove('delete_session'),
    setAttendance: async (token, sessionId, memberId, status) => {
      await rpc('set_session_attendance', { p_token: token, p_session_id: sessionId, p_member_id: memberId, p_status: status });
    },

    getFeedKey: async (token, memberId) =>
      (await call<{ feed_key: string }>('get_calendar_feed_key', { p_token: token, p_member_id: memberId })).feed_key,
    resetFeedKey: async (token, memberId) =>
      (await call<{ feed_key: string }>('reset_calendar_feed_key', { p_token: token, p_member_id: memberId })).feed_key,
  };
}
