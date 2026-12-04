-- A personal calendar feed for each member.
--
-- A calendar app (Google Calendar, Apple Calendar, Outlook) subscribes once to
-- an address that ends in the member's FEED KEY and then reads it again on its
-- own schedule. The feed is one-way and holds only planned sessions the member
-- is marked Going or Interested for.
--
-- 1. members.calendar_feed_key: a long random key, NULL until the member's
--    feed is first asked for. It is separate from the group's share token and
--    opens nothing but get_calendar_feed, which only reads. So an address
--    pasted into a calendar service can never be used to open the group, to
--    change anything, or to read anything other than that one member's feed.
-- 2. get_calendar_feed_key (group token + member): the member's key, made on
--    first use. reset_calendar_feed_key: a new key; the old address stops
--    working at once.
-- 3. get_calendar_feed (feed key only): everything needed to draw the feed,
--    and nothing else. An unknown key and the key of a deactivated member both
--    return NULL, with no error, so nothing shows whether a key exists.
--
-- The key is never returned by get_group_data or save_member (both build the
-- member they return column by column), and the tables stay closed to the API
-- roles, so the column cannot be read directly.

alter table public.members
  add column calendar_feed_key text unique
    check (calendar_feed_key is null or length(calendar_feed_key) >= 32);

-- ----------------------------------------------------------------- helpers

-- 64 hex characters, about 244 random bits: the same shape as a share token.
-- Not callable through the API.
create function app_private.new_feed_key()
returns text
language sql volatile set search_path = ''
as $$
  select replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
$$;
revoke all on function app_private.new_feed_key() from public;

-- ---------------------------------------------------------------- the keys

-- The member's feed key, created the first time it is asked for and the same
-- every time after that.
create function public.get_calendar_feed_key(p_token text, p_member_id uuid)
returns json
language plpgsql security definer set search_path = ''
as $$
declare
  v_group_id uuid := app_private.group_id_for_token(p_token);
  v_key text;
begin
  -- Lock the member row, so two first requests at once agree on one key.
  select m.calendar_feed_key into v_key
  from public.members m where m.id = p_member_id and m.group_id = v_group_id for update;
  if not found then raise exception 'Member not found'; end if;
  if v_key is null then
    update public.members set calendar_feed_key = app_private.new_feed_key()
    where id = p_member_id and group_id = v_group_id
    returning calendar_feed_key into v_key;
  end if;
  return json_build_object('member_id', p_member_id, 'feed_key', v_key);
end;
$$;

revoke all on function public.get_calendar_feed_key(text, uuid) from public;
grant execute on function public.get_calendar_feed_key(text, uuid) to anon, authenticated;

-- Replaces the member's feed key. The old address stops working at once;
-- calendars subscribed to it stop updating until they are given the new one.
create function public.reset_calendar_feed_key(p_token text, p_member_id uuid)
returns json
language plpgsql security definer set search_path = ''
as $$
declare
  v_group_id uuid := app_private.group_id_for_token(p_token);
  v_key text;
begin
  update public.members set calendar_feed_key = app_private.new_feed_key()
  where id = p_member_id and group_id = v_group_id
  returning calendar_feed_key into v_key;
  if not found then raise exception 'Member not found'; end if;
  return json_build_object('member_id', p_member_id, 'feed_key', v_key);
end;
$$;

revoke all on function public.reset_calendar_feed_key(text, uuid) from public;
grant execute on function public.reset_calendar_feed_key(text, uuid) to anon, authenticated;

-- ---------------------------------------------------------------- the feed

-- Everything needed to draw one member's feed, from the feed key alone:
--   group     its name and home time zone
--   member    their name
--   sessions  every planned session the member is Going or Interested for,
--             with the names of its gym and outlet (or its one-time place),
--             the zone its times are in (the place's, else the gym's, else
--             the group's), its date, times and note, the member's own answer,
--             and the names of everyone Going and Interested.
-- No ids other than the sessions' own, no share token, no passes, no money.
-- NULL for a key that matches nobody, or a member who has been deactivated.
create function public.get_calendar_feed(p_feed_key text)
returns json
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_member public.members;
begin
  if p_feed_key is null or length(p_feed_key) < 32 then
    return null;
  end if;
  select * into v_member from public.members m where m.calendar_feed_key = p_feed_key and m.active;
  if not found then
    return null;
  end if;
  return (
    select json_build_object(
      'group', json_build_object('name', g.name, 'time_zone', g.time_zone),
      'member', json_build_object('name', v_member.name),
      'sessions', (
        select coalesce(json_agg(json_build_object(
          'id', s.id,
          'gym_name', y.name,
          'outlet_name', o.name,
          'place_name', s.place_name,
          'time_zone', coalesce(s.time_zone, y.time_zone, g.time_zone),
          'session_date', s.session_date,
          'start_time', to_char(s.start_time, 'HH24:MI'),
          'end_time', to_char(s.end_time, 'HH24:MI'),
          'note', s.note,
          'status', mine.status,
          'going', (
            select coalesce(json_agg(m.name order by a.created_at, a.member_id), '[]'::json)
            from public.session_attendees a join public.members m on m.id = a.member_id
            where a.session_id = s.id and a.status = 'going'),
          'interested', (
            select coalesce(json_agg(m.name order by a.created_at, a.member_id), '[]'::json)
            from public.session_attendees a join public.members m on m.id = a.member_id
            where a.session_id = s.id and a.status = 'interested'))
          order by s.session_date, s.start_time nulls last, s.created_at, s.id), '[]'::json)
        from public.session_attendees mine
        join public.sessions s on s.id = mine.session_id and s.group_id = mine.group_id
        left join public.gyms y on y.id = s.gym_id
        left join public.outlets o on o.id = s.outlet_id
        where mine.member_id = v_member.id
          and mine.group_id = v_member.group_id
          and mine.status in ('going', 'interested')))
    from public.groups g where g.id = v_member.group_id);
end;
$$;

revoke all on function public.get_calendar_feed(text) from public;
grant execute on function public.get_calendar_feed(text) to anon, authenticated;
