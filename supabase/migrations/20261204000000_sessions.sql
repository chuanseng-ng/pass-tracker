-- Planned climbing sessions, with times and time zones.
--
-- 1. groups.time_zone is the group's HOME time zone, an IANA name such as
--    'Asia/Singapore'. gyms.time_zone is an optional zone for one gym, for a
--    gym abroad; NULL means "the group's".
-- 2. sessions: a planned visit on a date, at a gym (with an optional outlet)
--    OR at a one-time place typed in for that session only (place_name), never
--    both. A one-time place may carry its own time_zone; NULL means "the
--    group's". start_time and end_time are optional: a session can be saved
--    with just the day. Several sessions on one day are allowed, including two
--    at the same gym.
-- 3. session_attendees: one row per member per session who has answered:
--    going, interested or declined. No row means "no answer yet".
-- 4. uses.session_id: a use logged from a session is linked to it, so two
--    visits to one gym on one day stay apart. The link can only point at a
--    session of the same group and the same gym (so never at a one-time
--    place), and is cleared when the session is deleted.
--
-- A session's time is the WALL-CLOCK time at its place: session_date,
-- start_time and end_time are stored as entered, with no zone and no
-- conversion. The app works out the moment from the place's zone (the
-- session's, else the gym's, else the group's) when it shows the time to a
-- viewer somewhere else. Changing a zone therefore changes how existing
-- session times convert; it is always allowed.
--
-- Time zone names are checked against pg_timezone_names by the functions.

alter table public.groups
  add column time_zone text not null default 'Asia/Singapore';

alter table public.gyms
  add column time_zone text;

-- ------------------------------------------------------------------ tables

create table public.sessions (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  gym_id uuid,
  outlet_id uuid,
  place_name text check (place_name is null or length(btrim(place_name)) between 1 and 60),
  time_zone text, -- only for a one-time place; null = the group's
  session_date date not null,
  start_time time, -- null = time to be decided
  end_time time,
  note text check (note is null or char_length(note) <= 200),
  created_by uuid, -- the member who planned it; null = unknown or since deleted
  created_at timestamptz not null default clock_timestamp(),
  unique (id, group_id),
  unique (id, group_id, gym_id),
  constraint sessions_gym_or_place check ((gym_id is null) <> (place_name is null)),
  constraint sessions_zone_only_for_place check (time_zone is null or place_name is not null),
  constraint sessions_outlet_needs_gym check (outlet_id is null or gym_id is not null),
  constraint sessions_end_after_start check (end_time is null or (start_time is not null and end_time > start_time)),
  foreign key (gym_id, group_id) references public.gyms (id, group_id),
  -- Removing an outlet in Settings just takes it off the session.
  foreign key (outlet_id, gym_id) references public.outlets (id, gym_id) on delete set null (outlet_id),
  foreign key (created_by, group_id) references public.members (id, group_id) on delete set null (created_by)
);
create index sessions_group_idx on public.sessions (group_id);

-- The composite foreign keys make it impossible to answer for a member of
-- another group, or on another group's session.
create table public.session_attendees (
  session_id uuid not null,
  member_id uuid not null,
  group_id uuid not null references public.groups (id) on delete cascade,
  status text not null check (status in ('going', 'interested', 'declined')),
  created_at timestamptz not null default clock_timestamp(),
  primary key (session_id, member_id),
  foreign key (session_id, group_id) references public.sessions (id, group_id) on delete cascade,
  foreign key (member_id, group_id) references public.members (id, group_id) on delete cascade
);
create index session_attendees_group_idx on public.session_attendees (group_id);

-- A use may belong to a session of the same group at the same gym. Deleting
-- the session keeps the use and only clears the link.
alter table public.uses
  add column session_id uuid,
  add constraint uses_session_fkey foreign key (session_id, group_id, gym_id)
    references public.sessions (id, group_id, gym_id) on delete set null (session_id);
create index uses_session_idx on public.uses (session_id) where session_id is not null;

alter table public.sessions enable row level security;
alter table public.session_attendees enable row level security;

revoke all on public.sessions, public.session_attendees from public, anon, authenticated;

-- ----------------------------------------------------------------- helpers

-- Tidies a time zone argument: trimmed, blank or NULL becomes NULL, anything
-- else must be an IANA name PostgreSQL knows ('Asia/Tokyo', or 'UTC'), and is
-- returned spelled the way PostgreSQL spells it. Not callable through the API.
create function app_private.time_zone_name(p_time_zone text)
returns text
language plpgsql stable set search_path = ''
as $$
declare
  v_wanted text := nullif(btrim(p_time_zone), '');
  v_name text;
begin
  if v_wanted is null then
    return null;
  end if;
  select z.name into v_name
  from pg_catalog.pg_timezone_names z
  where lower(z.name) = lower(v_wanted)
    and z.name ~ '^(UTC|[A-Za-z_]+(/[A-Za-z0-9_+-]+)+)$'
    and z.name !~ '^(posix|right)/'
  limit 1;
  if v_name is null then
    raise exception 'Unknown time zone: use a name like Asia/Singapore' using errcode = 'P0001';
  end if;
  return v_name;
end;
$$;
revoke all on function app_private.time_zone_name(text) from public;

-- A session as the app reads it: times as HH:MM, or null.
create function app_private.session_json(p_row public.sessions)
returns json
language sql stable set search_path = ''
as $$
  select json_build_object(
    'id', p_row.id, 'group_id', p_row.group_id, 'gym_id', p_row.gym_id, 'outlet_id', p_row.outlet_id,
    'place_name', p_row.place_name, 'time_zone', p_row.time_zone, 'session_date', p_row.session_date,
    'start_time', to_char(p_row.start_time, 'HH24:MI'), 'end_time', to_char(p_row.end_time, 'HH24:MI'),
    'note', p_row.note, 'created_by', p_row.created_by, 'created_at', p_row.created_at);
$$;
revoke all on function app_private.session_json(public.sessions) from public;

-- ------------------------------------------------------------------ groups

-- create_group gains p_time_zone, the group's home time zone. It has a
-- default, so a phone still running the previous version of the app (which
-- does not send it) keeps working and gets Asia/Singapore. The app sends the
-- device's zone; a name PostgreSQL does not know also falls back to
-- Asia/Singapore here, so that an unusual device can still create a group.
drop function public.create_group(text, text[], text);

create function public.create_group(
  p_name text, p_member_names text[], p_currency text default 'SGD', p_time_zone text default null)
returns json
language plpgsql security definer set search_path = ''
as $$
declare
  v_group public.groups;
  v_time_zone text;
begin
  if coalesce(array_length(p_member_names, 1), 0) > 50 then
    raise exception 'Too many members';
  end if;
  begin
    v_time_zone := app_private.time_zone_name(p_time_zone);
  exception when others then
    v_time_zone := null;
  end;
  insert into public.groups (name, share_token, currency, time_zone)
  values (
    btrim(p_name),
    -- 64 hex characters, about 244 random bits
    replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
    coalesce(app_private.currency_code(p_currency), 'SGD'),
    coalesce(v_time_zone, 'Asia/Singapore')
  )
  returning * into v_group;

  insert into public.members (group_id, name, created_at)
  select v_group.id, btrim(t.name), clock_timestamp() + (t.ord * interval '1 microsecond')
  from unnest(p_member_names) with ordinality as t (name, ord)
  where btrim(t.name) <> '';

  return json_build_object(
    'id', v_group.id, 'name', v_group.name, 'share_token', v_group.share_token,
    'currency', v_group.currency, 'time_zone', v_group.time_zone);
end;
$$;

revoke all on function public.create_group(text, text[], text, text) from public;
grant execute on function public.create_group(text, text[], text, text) to anon, authenticated;

-- Changes a group's home time zone. Always allowed: nothing stored changes,
-- only how session times at gyms with no zone of their own convert.
create function public.set_group_time_zone(p_token text, p_time_zone text)
returns json
language plpgsql security definer set search_path = ''
as $$
declare
  v_group_id uuid := app_private.group_id_for_token(p_token);
  v_time_zone text := app_private.time_zone_name(p_time_zone);
  v_group public.groups;
begin
  if v_time_zone is null then
    raise exception 'Unknown time zone: use a name like Asia/Singapore';
  end if;
  update public.groups set time_zone = v_time_zone where id = v_group_id returning * into v_group;
  return json_build_object(
    'id', v_group.id, 'name', v_group.name, 'share_token', v_group.share_token,
    'currency', v_group.currency, 'time_zone', v_group.time_zone);
end;
$$;

revoke all on function public.set_group_time_zone(text, text) from public;
grant execute on function public.set_group_time_zone(text, text) to anon, authenticated;

-- get_group_data returns the time zones, the sessions and who answered.
-- (Uses are returned whole, so session_id is included already.) Same
-- signature, so it is replaced in place and keeps its grants.
create or replace function public.get_group_data(p_token text)
returns json
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_group_id uuid := app_private.group_id_for_token(p_token);
begin
  return json_build_object(
    'group', (
      select json_build_object('id', g.id, 'name', g.name, 'share_token', g.share_token,
        'currency', g.currency, 'time_zone', g.time_zone)
      from public.groups g where g.id = v_group_id),
    'members', (
      select coalesce(json_agg(json_build_object(
        'id', m.id, 'group_id', m.group_id, 'name', m.name, 'active', m.active, 'user_id', m.user_id)
        order by m.created_at, m.id), '[]'::json)
      from public.members m where m.group_id = v_group_id),
    'gyms', (
      select coalesce(json_agg(json_build_object(
        'id', y.id, 'group_id', y.group_id, 'name', y.name, 'default_validity_days', y.default_validity_days,
        'color', y.color, 'currency', y.currency, 'time_zone', y.time_zone)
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
      from public.repayments r where r.group_id = v_group_id),
    'sessions', (
      select coalesce(json_agg(app_private.session_json(s)
        order by s.session_date, s.start_time nulls last, s.created_at, s.id), '[]'::json)
      from public.sessions s where s.group_id = v_group_id),
    'session_attendees', (
      select coalesce(json_agg(json_build_object(
        'session_id', a.session_id, 'member_id', a.member_id, 'status', a.status)
        order by a.created_at, a.member_id), '[]'::json)
      from public.session_attendees a where a.group_id = v_group_id)
  );
end;
$$;

revoke all on function public.get_group_data(text) from public;
grant execute on function public.get_group_data(text) to anon, authenticated;

-- -------------------------------------------------------------------- gyms

-- save_gym gains p_time_zone. It has a default, so a phone still running the
-- previous version of the app (which does not send it) keeps working, and
-- cannot reset a gym's zone by renaming it:
--   NULL (not sent)  a new gym gets none; an existing gym KEEPS what it has
--   blank ('')       the group's time zone (stored as NULL)
--   a name           that zone
drop function public.save_gym(text, uuid, text, integer, text, text);

create function public.save_gym(
  p_token text, p_id uuid, p_name text, p_default_validity_days integer, p_color text default null,
  p_currency text default null, p_time_zone text default null)
returns json
language plpgsql security definer set search_path = ''
as $$
declare
  v_group_id uuid := app_private.group_id_for_token(p_token);
  v_color text := nullif(btrim(p_color), '');
  v_currency text := app_private.currency_code(p_currency);
  v_time_zone text := app_private.time_zone_name(p_time_zone);
  v_row public.gyms;
begin
  if p_id is null then
    insert into public.gyms (group_id, name, default_validity_days, color, currency, time_zone)
    values (v_group_id, btrim(p_name), p_default_validity_days, v_color, v_currency, v_time_zone)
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
    if p_time_zone is null then
      v_time_zone := v_row.time_zone;
    end if;
    update public.gyms set
      name = btrim(p_name), default_validity_days = p_default_validity_days, color = v_color,
      currency = v_currency, time_zone = v_time_zone
    where id = p_id and group_id = v_group_id
    returning * into v_row;
  end if;
  return json_build_object('id', v_row.id, 'group_id', v_row.group_id, 'name', v_row.name,
    'default_validity_days', v_row.default_validity_days, 'color', v_row.color, 'currency', v_row.currency,
    'time_zone', v_row.time_zone);
end;
$$;

revoke all on function public.save_gym(text, uuid, text, integer, text, text, text) from public;
grant execute on function public.save_gym(text, uuid, text, integer, text, text, text) to anon, authenticated;

-- -------------------------------------------------------------------- uses

-- save_use gains p_session_id, the session the use was logged from. It is
-- text, not uuid, so that "not sent" and "no session" can be told apart, and
-- it has a default so the previous version of the app keeps working:
--   NULL (not sent)  a new use has no session; an existing use KEEPS its
--                    session, unless it is being moved to another gym, which
--                    takes it out of the session
--   blank ('')       no session
--   an id            that session, which must be at the use's gym
drop function public.save_use(text, uuid, uuid, uuid, uuid, uuid, date, integer, text);

create function public.save_use(
  p_token text, p_id uuid, p_gym_id uuid, p_outlet_id uuid, p_owner_id uuid, p_used_by_id uuid,
  p_used_on date, p_pass_count integer, p_note text default null, p_session_id text default null)
returns json
language plpgsql security definer set search_path = ''
as $$
declare
  v_group_id uuid := app_private.group_id_for_token(p_token);
  v_note text := nullif(btrim(p_note), '');
  v_session_id uuid := nullif(btrim(p_session_id), '')::uuid;
  v_row public.uses;
begin
  if v_session_id is not null and not exists (
    select 1 from public.sessions s
    where s.id = v_session_id and s.group_id = v_group_id and s.gym_id = p_gym_id)
  then
    raise exception 'Session not found at this gym';
  end if;
  if p_id is null then
    insert into public.uses (group_id, gym_id, outlet_id, owner_id, used_by_id, used_on, pass_count, note, session_id)
    values (v_group_id, p_gym_id, p_outlet_id, p_owner_id, p_used_by_id, p_used_on, p_pass_count, v_note, v_session_id)
    returning * into v_row;
  else
    update public.uses u set
      gym_id = p_gym_id, outlet_id = p_outlet_id, owner_id = p_owner_id, used_by_id = p_used_by_id,
      used_on = p_used_on, pass_count = p_pass_count, note = v_note,
      session_id = case
        when p_session_id is not null then v_session_id
        when u.gym_id = p_gym_id then u.session_id
        else null
      end
    where u.id = p_id and u.group_id = v_group_id
    returning * into v_row;
    if not found then raise exception 'Use not found'; end if;
  end if;
  return row_to_json(v_row);
end;
$$;

revoke all on function public.save_use(text, uuid, uuid, uuid, uuid, uuid, date, integer, text, text) from public;
grant execute on function public.save_use(text, uuid, uuid, uuid, uuid, uuid, date, integer, text, text) to anon, authenticated;

-- ---------------------------------------------------------------- sessions

-- Inserts when p_id is null and updates otherwise.
--   * Exactly one of p_gym_id and p_place_name. p_time_zone is only kept for
--     a one-time place (blank = the group's); for a gym it is ignored.
--   * p_created_by and p_going only matter when creating. The creator is
--     marked Going unless p_going is given, in which case exactly those
--     members are marked Going.
--   * The gym of a session that already has uses logged cannot be changed.
create function public.save_session(
  p_token text, p_id uuid, p_gym_id uuid, p_outlet_id uuid, p_place_name text, p_time_zone text,
  p_session_date date, p_start_time time, p_end_time time, p_note text,
  p_created_by uuid default null, p_going uuid[] default null)
returns json
language plpgsql security definer set search_path = ''
as $$
declare
  v_group_id uuid := app_private.group_id_for_token(p_token);
  v_place text := nullif(btrim(p_place_name), '');
  v_note text := nullif(btrim(p_note), '');
  v_time_zone text;
  v_now timestamptz := clock_timestamp();
  v_row public.sessions;
begin
  if (p_gym_id is null) = (v_place is null) then
    raise exception 'A session needs a gym or a place name, not both';
  end if;
  if char_length(v_place) > 60 then
    raise exception 'Place name is longer than 60 characters';
  end if;
  if p_session_date is null then
    raise exception 'A session needs a date';
  end if;
  if p_end_time is not null and p_start_time is null then
    raise exception 'An end time needs a start time';
  end if;
  if p_end_time <= p_start_time then
    raise exception 'The end time must be after the start time';
  end if;
  if char_length(v_note) > 200 then
    raise exception 'Note is longer than 200 characters';
  end if;
  if v_place is not null then
    v_time_zone := app_private.time_zone_name(p_time_zone);
  end if;

  if p_id is null then
    insert into public.sessions
      (group_id, gym_id, outlet_id, place_name, time_zone, session_date, start_time, end_time, note, created_by)
    values
      (v_group_id, p_gym_id, p_outlet_id, v_place, v_time_zone, p_session_date, p_start_time, p_end_time, v_note, p_created_by)
    returning * into v_row;

    -- One base time plus the position in the list, so they read back in the order given.
    insert into public.session_attendees (session_id, member_id, group_id, status, created_at)
    select v_row.id, t.member_id, v_group_id, 'going', v_now + (min(t.ord) * interval '1 microsecond')
    from unnest(coalesce(p_going, array[p_created_by])) with ordinality as t (member_id, ord)
    where t.member_id is not null
    group by t.member_id;
  else
    select * into v_row from public.sessions where id = p_id and group_id = v_group_id for update;
    if not found then raise exception 'Session not found'; end if;
    if p_gym_id is distinct from v_row.gym_id
      and exists (select 1 from public.uses u where u.session_id = p_id)
    then
      raise exception 'Session gym is locked: uses are already logged for this session';
    end if;
    update public.sessions set
      gym_id = p_gym_id, outlet_id = p_outlet_id, place_name = v_place, time_zone = v_time_zone,
      session_date = p_session_date, start_time = p_start_time, end_time = p_end_time, note = v_note
    where id = p_id and group_id = v_group_id
    returning * into v_row;
  end if;
  return app_private.session_json(v_row);
end;
$$;

revoke all on function public.save_session(text, uuid, uuid, uuid, text, text, date, time, time, text, uuid, uuid[]) from public;
grant execute on function public.save_session(text, uuid, uuid, uuid, text, text, date, time, time, text, uuid, uuid[]) to anon, authenticated;

-- Deleting a session removes its answers; uses logged from it stay, unlinked.
create function public.delete_session(p_token text, p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_group_id uuid := app_private.group_id_for_token(p_token);
begin
  delete from public.sessions where id = p_id and group_id = v_group_id;
  if not found then raise exception 'Session not found'; end if;
end;
$$;

revoke all on function public.delete_session(text, uuid) from public;
grant execute on function public.delete_session(text, uuid) to anon, authenticated;

-- Sets one member's answer for a session: 'going', 'interested' or
-- 'declined'. NULL or blank clears it ("no answer yet"). Returns the answer,
-- or null when cleared.
create function public.set_session_attendance(p_token text, p_session_id uuid, p_member_id uuid, p_status text)
returns json
language plpgsql security definer set search_path = ''
as $$
declare
  v_group_id uuid := app_private.group_id_for_token(p_token);
  v_status text := nullif(lower(btrim(p_status)), '');
begin
  if not exists (select 1 from public.sessions s where s.id = p_session_id and s.group_id = v_group_id) then
    raise exception 'Session not found';
  end if;
  if not exists (select 1 from public.members m where m.id = p_member_id and m.group_id = v_group_id) then
    raise exception 'Member not found';
  end if;
  if v_status is null then
    delete from public.session_attendees where session_id = p_session_id and member_id = p_member_id;
    return null;
  end if;
  if v_status not in ('going', 'interested', 'declined') then
    raise exception 'An answer must be going, interested or declined';
  end if;
  insert into public.session_attendees (session_id, member_id, group_id, status)
  values (p_session_id, p_member_id, v_group_id, v_status)
  on conflict (session_id, member_id) do update set status = excluded.status;
  return json_build_object('session_id', p_session_id, 'member_id', p_member_id, 'status', v_status);
end;
$$;

revoke all on function public.set_session_attendance(text, uuid, uuid, text) from public;
grant execute on function public.set_session_attendance(text, uuid, uuid, text) to anon, authenticated;
