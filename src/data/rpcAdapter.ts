import type { Group, GroupData, Gym, Member, Outlet, Purchase, Repayment, Use } from '../core/ledger';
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

  return {
    createGroup: (name, memberNames, currency) =>
      call<Group>('create_group', { p_name: name, p_member_names: memberNames, p_currency: currency ?? null }),
    getGroupData: (token) => call<GroupData>('get_group_data', { p_token: token }),
    setGroupCurrency: (token, currency) => call<Group>('set_group_currency', { p_token: token, p_currency: currency }),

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
  };
}
