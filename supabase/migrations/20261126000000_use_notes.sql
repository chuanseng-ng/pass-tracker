-- Comments on uses, and uses by someone outside the group.
--
-- 1. uses.note: an optional short comment ("Sold to a friend", "Gifted").
--    It is only text; it never affects balances or money owed.
-- 2. uses.used_by_id may now be null, meaning the pass was used by someone
--    who is not a member of the group. Such a use still takes a pass off the
--    owner's balance but creates no debt, because debts are only between
--    members. The (used_by_id, group_id) foreign key still applies whenever
--    used_by_id is set.

alter table public.uses
  add column note text,
  add constraint uses_note_length check (note is null or char_length(note) <= 200),
  alter column used_by_id drop not null;

-- save_use gains p_note. It has a default, so a phone still running the
-- previous version of the app (which does not send it) keeps working.
drop function public.save_use(text, uuid, uuid, uuid, uuid, uuid, date, integer);

create function public.save_use(
  p_token text, p_id uuid, p_gym_id uuid, p_outlet_id uuid, p_owner_id uuid, p_used_by_id uuid,
  p_used_on date, p_pass_count integer, p_note text default null)
returns json
language plpgsql security definer set search_path = ''
as $$
declare
  v_group_id uuid := app_private.group_id_for_token(p_token);
  v_note text := nullif(btrim(p_note), '');
  v_row public.uses;
begin
  if p_id is null then
    insert into public.uses (group_id, gym_id, outlet_id, owner_id, used_by_id, used_on, pass_count, note)
    values (v_group_id, p_gym_id, p_outlet_id, p_owner_id, p_used_by_id, p_used_on, p_pass_count, v_note)
    returning * into v_row;
  else
    update public.uses set
      gym_id = p_gym_id, outlet_id = p_outlet_id, owner_id = p_owner_id, used_by_id = p_used_by_id,
      used_on = p_used_on, pass_count = p_pass_count, note = v_note
    where id = p_id and group_id = v_group_id
    returning * into v_row;
    if not found then raise exception 'Use not found'; end if;
  end if;
  return row_to_json(v_row);
end;
$$;

revoke all on function public.save_use(text, uuid, uuid, uuid, uuid, uuid, date, integer, text) from public;
grant execute on function public.save_use(text, uuid, uuid, uuid, uuid, uuid, date, integer, text) to anon, authenticated;
