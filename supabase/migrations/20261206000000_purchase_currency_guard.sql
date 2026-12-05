-- A priced purchase cannot be moved to a gym that uses another currency.
--
-- A price is stored as a bare number; its currency is the currency of the gym
-- the purchase belongs to (the gym's own, else the group's main currency).
-- Moving a purchase that has a price to a gym in a different currency would
-- therefore relabel the number (S$174.50 would become RM 174.50) and change
-- what people owe, without anyone entering a new price.
--
-- The Edit purchase form has refused this since it was found. This makes the
-- database refuse it too, so an out-of-date copy of the app, two people
-- editing at once, or a caller that is not the form cannot do it either. It
-- joins the two guards from 20261130000000_currencies.sql (a gym's currency,
-- and the group's main currency, are fixed once priced entries exist).
--
-- The rule, on updating an existing purchase:
--   the stored row has a price, AND the saved row has a price, AND the gym
--   changes, AND the two gyms' currencies differ  ->  refused.
-- Still allowed: moving a purchase that has no price; moving one while
-- clearing its price (the price can then be entered again in the new
-- currency); moving between gyms that share a currency; any edit that keeps
-- the gym.
--
-- The argument list is unchanged, so every version of the app keeps working,
-- and CREATE OR REPLACE keeps the function's existing grants.

create or replace function public.save_purchase(
  p_token text, p_id uuid, p_gym_id uuid, p_outlet_id uuid, p_owner_id uuid,
  p_purchased_on date, p_pass_count integer, p_total_price_cents integer, p_expires_on date)
returns json
language plpgsql security definer set search_path = ''
as $$
declare
  v_group_id uuid := app_private.group_id_for_token(p_token);
  v_row public.purchases;
  v_stored public.purchases;
  v_old_currency text;
  v_new_currency text;
begin
  if p_id is null then
    insert into public.purchases
      (group_id, gym_id, outlet_id, owner_id, purchased_on, pass_count, total_price_cents, expires_on)
    values
      (v_group_id, p_gym_id, p_outlet_id, p_owner_id, p_purchased_on, p_pass_count, p_total_price_cents, p_expires_on)
    returning * into v_row;
  else
    -- Lock the row so the check and the update see the same purchase.
    select * into v_stored from public.purchases where id = p_id and group_id = v_group_id for update;
    if not found then raise exception 'Purchase not found'; end if;

    if v_stored.total_price_cents is not null
       and p_total_price_cents is not null
       and p_gym_id is distinct from v_stored.gym_id then
      select coalesce(y.currency, g.currency) into v_old_currency
      from public.gyms y join public.groups g on g.id = y.group_id
      where y.id = v_stored.gym_id and y.group_id = v_group_id;
      select coalesce(y.currency, g.currency) into v_new_currency
      from public.gyms y join public.groups g on g.id = y.group_id
      where y.id = p_gym_id and y.group_id = v_group_id;
      -- A gym that is not in this group has no currency here; the update
      -- below rejects it through the foreign key, as it always has.
      if v_new_currency is not null and v_new_currency is distinct from v_old_currency then
        raise exception 'Purchase price is in another currency: clear the price before moving it to a gym that uses a different currency'
          using errcode = 'P0001';
      end if;
    end if;

    update public.purchases set
      gym_id = p_gym_id, outlet_id = p_outlet_id, owner_id = p_owner_id, purchased_on = p_purchased_on,
      pass_count = p_pass_count, total_price_cents = p_total_price_cents, expires_on = p_expires_on
    where id = p_id and group_id = v_group_id
    returning * into v_row;
  end if;
  return row_to_json(v_row);
end;
$$;
