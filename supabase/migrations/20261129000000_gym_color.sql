-- A colour for each gym.
--
-- gyms.color: an optional key from the app's fixed palette of twelve colours
-- (src/lib/gymColors.ts). NULL means "automatic": the app works the colour
-- out from the group's gyms in creation order, and nothing is stored. A key
-- is stored only when someone picks a colour for the gym in Settings, so the
-- whole group sees the same one. It is only presentation; it never affects
-- balances or money owed.

alter table public.gyms
  add column color text,
  add constraint gyms_color_known check (color is null or color in (
    'blue', 'orange', 'green', 'magenta', 'purple', 'teal',
    'yellow', 'slate', 'red', 'sky', 'lime', 'brown'));

-- get_group_data returns the colour with each gym. Same signature, so it is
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
        'color', y.color)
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

-- save_gym gains p_color. It has a default, so a phone still running the
-- previous version of the app (which does not send it) keeps working; a gym
-- saved that way is on automatic. A blank value also means automatic, and a
-- key outside the palette is rejected by the check on the column.
drop function public.save_gym(text, uuid, text, integer);

create function public.save_gym(
  p_token text, p_id uuid, p_name text, p_default_validity_days integer, p_color text default null)
returns json
language plpgsql security definer set search_path = ''
as $$
declare
  v_group_id uuid := app_private.group_id_for_token(p_token);
  v_color text := nullif(btrim(p_color), '');
  v_row public.gyms;
begin
  if p_id is null then
    insert into public.gyms (group_id, name, default_validity_days, color)
    values (v_group_id, btrim(p_name), p_default_validity_days, v_color)
    returning * into v_row;
  else
    update public.gyms set name = btrim(p_name), default_validity_days = p_default_validity_days, color = v_color
    where id = p_id and group_id = v_group_id
    returning * into v_row;
    if not found then raise exception 'Gym not found'; end if;
  end if;
  return json_build_object('id', v_row.id, 'group_id', v_row.group_id, 'name', v_row.name,
    'default_validity_days', v_row.default_validity_days, 'color', v_row.color);
end;
$$;

revoke all on function public.save_gym(text, uuid, text, integer, text) from public;
grant execute on function public.save_gym(text, uuid, text, integer, text) to anon, authenticated;
