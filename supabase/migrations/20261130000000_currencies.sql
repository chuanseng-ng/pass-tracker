-- More than one currency.
--
-- 1. groups.currency is the group's MAIN currency. It was always 'SGD'; it
--    can now be chosen when the group is created and changed afterwards with
--    set_group_currency (see the guard below).
-- 2. gyms.currency: an optional currency for one gym, for a gym abroad. NULL
--    means "the group's main currency". Every purchase at a gym is in that
--    gym's currency; there is no currency on a purchase.
-- 3. repayments.currency: the currency a repayment was paid in. NULL means
--    "the group's main currency", and the main currency is always stored as
--    NULL, never by its code.
--
-- Amounts stay in the existing integer columns (purchases.total_price_cents,
-- repayments.amount_cents) and are whole numbers of the MINOR UNIT of the
-- row's currency: cents for a two-decimal currency, whole units for one with
-- no minor unit (JPY, KRW, IDR, VND). The column names are kept so the
-- previous version of the app keeps working.
--
-- Nothing is ever converted. The app keeps what people owe separately per
-- currency. Because an amount is only a number plus the currency its gym (or
-- group) points to, changing that currency would silently relabel it and
-- change what people owe. So the functions refuse:
--   (a) changing a gym's currency once the gym has a purchase with a price;
--   (b) changing a group's main currency once it has a priced purchase at a
--       gym with no currency of its own, or a repayment in the main currency.
--
-- A currency is stored as a three-letter uppercase code. Which codes the app
-- offers, and how many decimals each has, is in src/lib/currencies.ts.

alter table public.groups
  add constraint groups_currency_code check (currency ~ '^[A-Z]{3}$');

alter table public.gyms
  add column currency text,
  add constraint gyms_currency_code check (currency is null or currency ~ '^[A-Z]{3}$');

alter table public.repayments
  add column currency text,
  add constraint repayments_currency_code check (currency is null or currency ~ '^[A-Z]{3}$');

-- Tidies a currency argument: trimmed and upper-cased, blank or NULL becomes
-- NULL, anything else must be three letters. Not callable through the API.
create function app_private.currency_code(p_currency text)
returns text
language plpgsql immutable set search_path = ''
as $$
declare
  v_code text := nullif(upper(btrim(p_currency)), '');
begin
  if v_code is not null and v_code !~ '^[A-Z]{3}$' then
    raise exception 'Currency must be a three-letter code like SGD' using errcode = 'P0001';
  end if;
  return v_code;
end;
$$;
revoke all on function app_private.currency_code(text) from public;

-- create_group gains p_currency, the main currency. It has a default, so a
-- phone still running the previous version of the app (which does not send
-- it) keeps working and gets SGD as before.
drop function public.create_group(text, text[]);

create function public.create_group(p_name text, p_member_names text[], p_currency text default 'SGD')
returns json
language plpgsql security definer set search_path = ''
as $$
declare
  v_group public.groups;
begin
  if coalesce(array_length(p_member_names, 1), 0) > 50 then
    raise exception 'Too many members';
  end if;
  insert into public.groups (name, share_token, currency)
  values (
    btrim(p_name),
    -- 64 hex characters, about 244 random bits
    replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
    coalesce(app_private.currency_code(p_currency), 'SGD')
  )
  returning * into v_group;

  insert into public.members (group_id, name, created_at)
  select v_group.id, btrim(t.name), clock_timestamp() + (t.ord * interval '1 microsecond')
  from unnest(p_member_names) with ordinality as t (name, ord)
  where btrim(t.name) <> '';

  return json_build_object(
    'id', v_group.id, 'name', v_group.name,
    'share_token', v_group.share_token, 'currency', v_group.currency);
end;
$$;

revoke all on function public.create_group(text, text[], text) from public;
grant execute on function public.create_group(text, text[], text) to anon, authenticated;

-- Changes a group's main currency, subject to guard (b) above.
create function public.set_group_currency(p_token text, p_currency text)
returns json
language plpgsql security definer set search_path = ''
as $$
declare
  v_group_id uuid := app_private.group_id_for_token(p_token);
  v_code text := app_private.currency_code(p_currency);
  v_group public.groups;
begin
  if v_code is null then
    raise exception 'Currency must be a three-letter code like SGD';
  end if;
  -- Lock the group row so two changes cannot interleave.
  select * into v_group from public.groups g where g.id = v_group_id for update;

  if v_code <> v_group.currency then
    if exists (
         select 1 from public.purchases p join public.gyms y on y.id = p.gym_id
         where p.group_id = v_group_id and p.total_price_cents is not null and y.currency is null)
       or exists (
         select 1 from public.repayments r where r.group_id = v_group_id and r.currency is null)
    then
      raise exception 'Group currency is locked: purchases or repayments are already recorded in it';
    end if;
    update public.groups set currency = v_code where id = v_group_id returning * into v_group;
    -- Keep "the main currency is stored as NULL" true for repayments that
    -- were recorded in what has just become the main currency.
    update public.repayments set currency = null where group_id = v_group_id and currency = v_code;
  end if;

  return json_build_object(
    'id', v_group.id, 'name', v_group.name,
    'share_token', v_group.share_token, 'currency', v_group.currency);
end;
$$;

revoke all on function public.set_group_currency(text, text) from public;
grant execute on function public.set_group_currency(text, text) to anon, authenticated;

-- get_group_data returns the currency with each gym. (Repayments are returned
-- whole, so their currency is included already.) Same signature, so it is
-- replaced in place and keeps its grants.
create or replace function public.get_group_data(p_token text)
returns json
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_group_id uuid := app_private.group_id_for_token(p_token);
begin
  return json_build_object(
    'group', (
      select json_build_object('id', g.id, 'name', g.name, 'share_token', g.share_token, 'currency', g.currency)
      from public.groups g where g.id = v_group_id),
    'members', (
      select coalesce(json_agg(json_build_object(
        'id', m.id, 'group_id', m.group_id, 'name', m.name, 'active', m.active, 'user_id', m.user_id)
        order by m.created_at, m.id), '[]'::json)
      from public.members m where m.group_id = v_group_id),
    'gyms', (
      select coalesce(json_agg(json_build_object(
        'id', y.id, 'group_id', y.group_id, 'name', y.name, 'default_validity_days', y.default_validity_days,
        'color', y.color, 'currency', y.currency)
        order by y.created_at, y.id), '[]'::json)
      from public.gyms y where y.group_id = v_group_id),
    'outlets', (
      select coalesce(json_agg(json_build_object('id', o.id, 'gym_id', o.gym_id, 'name', o.name)
        order by o.created_at, o.id), '[]'::json)
      from public.outlets o join public.gyms y on y.id = o.gym_id where y.group_id = v_group_id),
    'purchases', (
      select coalesce(json_agg(row_to_json(p) order by p.purchased_on, p.created_at, p.id), '[]'::json)
      from public.purchases p where p.group_id = v_group_id),
    'uses', (
      select coalesce(json_agg(row_to_json(u) order by u.used_on, u.created_at, u.id), '[]'::json)
      from public.uses u where u.group_id = v_group_id),
    'repayments', (
      select coalesce(json_agg(row_to_json(r) order by r.paid_on, r.created_at, r.id), '[]'::json)
      from public.repayments r where r.group_id = v_group_id)
  );
end;
$$;

revoke all on function public.get_group_data(text) from public;
grant execute on function public.get_group_data(text) to anon, authenticated;

-- save_gym gains p_currency. It has a default, so a phone still running the
-- previous version of the app (which does not send it) keeps working. To
-- make sure such a phone can never reset a gym's currency by renaming it:
--   NULL (not sent)  a new gym gets none; an existing gym KEEPS what it has
--   blank ('')       the group's main currency (stored as NULL)
--   a code           that currency
-- Changing the stored value is subject to guard (a) above.
drop function public.save_gym(text, uuid, text, integer, text);

create function public.save_gym(
  p_token text, p_id uuid, p_name text, p_default_validity_days integer, p_color text default null,
  p_currency text default null)
returns json
language plpgsql security definer set search_path = ''
as $$
declare
  v_group_id uuid := app_private.group_id_for_token(p_token);
  v_color text := nullif(btrim(p_color), '');
  v_currency text := app_private.currency_code(p_currency);
  v_row public.gyms;
begin
  if p_id is null then
    insert into public.gyms (group_id, name, default_validity_days, color, currency)
    values (v_group_id, btrim(p_name), p_default_validity_days, v_color, v_currency)
    returning * into v_row;
  else
    -- Lock the gym row, so two saves of the same gym cannot interleave and no
    -- purchase can be added at it between the check and the change.
    select * into v_row from public.gyms where id = p_id and group_id = v_group_id for update;
    if not found then raise exception 'Gym not found'; end if;
    if p_currency is null then
      v_currency := v_row.currency;
    elsif v_currency is distinct from v_row.currency
      and exists (select 1 from public.purchases p where p.gym_id = p_id and p.total_price_cents is not null)
    then
      raise exception 'Gym currency is locked: this gym already has purchases with a price';
    end if;
    update public.gyms set
      name = btrim(p_name), default_validity_days = p_default_validity_days, color = v_color, currency = v_currency
    where id = p_id and group_id = v_group_id
    returning * into v_row;
  end if;
  return json_build_object('id', v_row.id, 'group_id', v_row.group_id, 'name', v_row.name,
    'default_validity_days', v_row.default_validity_days, 'color', v_row.color, 'currency', v_row.currency);
end;
$$;

revoke all on function public.save_gym(text, uuid, text, integer, text, text) from public;
grant execute on function public.save_gym(text, uuid, text, integer, text, text) to anon, authenticated;

-- save_repayment gains p_currency, with a default for the same reason:
--   NULL (not sent)  a new repayment is in the main currency; an existing
--                    one KEEPS its currency
--   blank ('')       the group's main currency
--   a code           that currency
-- The main currency is always stored as NULL, whichever way it was asked for.
drop function public.save_repayment(text, uuid, uuid, uuid, integer, date);

create function public.save_repayment(
  p_token text, p_id uuid, p_from_member_id uuid, p_to_member_id uuid, p_amount_cents integer, p_paid_on date,
  p_currency text default null)
returns json
language plpgsql security definer set search_path = ''
as $$
declare
  v_group_id uuid := app_private.group_id_for_token(p_token);
  v_currency text := app_private.currency_code(p_currency);
  v_row public.repayments;
begin
  -- Share-lock the group row so its main currency cannot change underneath.
  if v_currency = (select g.currency from public.groups g where g.id = v_group_id for share) then
    v_currency := null;
  end if;
  if p_id is null then
    insert into public.repayments (group_id, from_member_id, to_member_id, amount_cents, paid_on, currency)
    values (v_group_id, p_from_member_id, p_to_member_id, p_amount_cents, p_paid_on, v_currency)
    returning * into v_row;
  else
    update public.repayments set
      from_member_id = p_from_member_id, to_member_id = p_to_member_id,
      amount_cents = p_amount_cents, paid_on = p_paid_on,
      currency = case when p_currency is null then currency else v_currency end
    where id = p_id and group_id = v_group_id
    returning * into v_row;
    if not found then raise exception 'Repayment not found'; end if;
  end if;
  return row_to_json(v_row);
end;
$$;

revoke all on function public.save_repayment(text, uuid, uuid, uuid, integer, date, text) from public;
grant execute on function public.save_repayment(text, uuid, uuid, uuid, integer, date, text) to anon, authenticated;
