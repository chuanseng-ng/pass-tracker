-- pass-tracker: initial schema.
--
-- Access model (no logins yet):
--   * Every table has row level security ON and NO policies, and table
--     privileges are revoked from the API roles, so `anon` / `authenticated`
--     cannot read or write tables directly.
--   * All access goes through the SECURITY DEFINER functions below. Each one
--     takes the group's share token and resolves it to a group first.
--   * Balances and debts are never stored; the app computes them from rows.
--
-- Adding logins later needs no table change: members.user_id is already
-- there to link a member to an auth user.

create schema if not exists app_private;
revoke all on schema app_private from public;

-- ------------------------------------------------------------------ tables

create table public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 80),
  share_token text not null unique check (length(share_token) >= 32),
  currency text not null default 'SGD',
  created_at timestamptz not null default clock_timestamp()
);

create table public.members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 40),
  active boolean not null default true,
  user_id uuid, -- for individual logins later (auth.users.id); unused for now
  created_at timestamptz not null default clock_timestamp(),
  unique (id, group_id)
);
create unique index members_group_name_key on public.members (group_id, lower(name));

create table public.gyms (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 40),
  default_validity_days integer check (default_validity_days > 0),
  created_at timestamptz not null default clock_timestamp(),
  unique (id, group_id)
);
create unique index gyms_group_name_key on public.gyms (group_id, lower(name));

create table public.outlets (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 40),
  created_at timestamptz not null default clock_timestamp(),
  unique (id, gym_id)
);
-- The same outlet name may exist under two different gyms, but not twice in one.
create unique index outlets_gym_name_key on public.outlets (gym_id, lower(name));

-- The composite foreign keys make it impossible to point a row at a gym,
-- outlet or member that belongs to a different group (or a different gym).
create table public.purchases (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  gym_id uuid not null,
  outlet_id uuid,
  owner_id uuid not null, -- the member who paid
  purchased_on date not null,
  pass_count integer not null check (pass_count > 0),
  total_price_cents integer check (total_price_cents >= 0), -- null = not entered yet
  expires_on date check (expires_on >= purchased_on),        -- null = no expiry known
  created_at timestamptz not null default clock_timestamp(),
  foreign key (gym_id, group_id) references public.gyms (id, group_id),
  foreign key (outlet_id, gym_id) references public.outlets (id, gym_id),
  foreign key (owner_id, group_id) references public.members (id, group_id)
);
create index purchases_group_idx on public.purchases (group_id);

-- No balance check here on purpose: imported history must never fail, so a
-- use may exceed the passes available. The app reports the shortfall.
create table public.uses (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  gym_id uuid not null,
  outlet_id uuid,
  owner_id uuid not null,   -- whose passes
  used_by_id uuid not null, -- who climbed
  used_on date not null,
  pass_count integer not null check (pass_count > 0),
  created_at timestamptz not null default clock_timestamp(),
  foreign key (gym_id, group_id) references public.gyms (id, group_id),
  foreign key (outlet_id, gym_id) references public.outlets (id, gym_id),
  foreign key (owner_id, group_id) references public.members (id, group_id),
  foreign key (used_by_id, group_id) references public.members (id, group_id)
);
create index uses_group_idx on public.uses (group_id);

create table public.repayments (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  from_member_id uuid not null,
  to_member_id uuid not null,
  amount_cents integer not null check (amount_cents > 0),
  paid_on date not null,
  created_at timestamptz not null default clock_timestamp(),
  check (from_member_id <> to_member_id),
  foreign key (from_member_id, group_id) references public.members (id, group_id),
  foreign key (to_member_id, group_id) references public.members (id, group_id)
);
create index repayments_group_idx on public.repayments (group_id);

-- ------------------------------------------------- lock the tables down

alter table public.groups enable row level security;
alter table public.members enable row level security;
alter table public.gyms enable row level security;
alter table public.outlets enable row level security;
alter table public.purchases enable row level security;
alter table public.uses enable row level security;
alter table public.repayments enable row level security;

revoke all on public.groups, public.members, public.gyms, public.outlets,
  public.purchases, public.uses, public.repayments
  from public, anon, authenticated;

-- -------------------------------------------------------------- functions

-- Resolves a share token to its group, or fails. Not callable through the API.
create function app_private.group_id_for_token(p_token text)
returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_group_id uuid;
begin
  select g.id into v_group_id from public.groups g where g.share_token = p_token;
  if v_group_id is null then
    raise exception 'Unknown group link' using errcode = 'P0001';
  end if;
  return v_group_id;
end;
$$;
revoke all on function app_private.group_id_for_token(text) from public;

create function public.create_group(p_name text, p_member_names text[])
returns json
language plpgsql security definer set search_path = ''
as $$
declare
  v_group public.groups;
begin
  if coalesce(array_length(p_member_names, 1), 0) > 50 then
    raise exception 'Too many members';
  end if;
  insert into public.groups (name, share_token)
  values (
    btrim(p_name),
    -- 64 hex characters, about 244 random bits
    replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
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

-- Everything the app needs for one group, in one call.
create function public.get_group_data(p_token text)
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
        'id', y.id, 'group_id', y.group_id, 'name', y.name, 'default_validity_days', y.default_validity_days)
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

-- The save_* functions insert when p_id is null and update otherwise.

create function public.save_member(p_token text, p_id uuid, p_name text, p_active boolean)
returns json
language plpgsql security definer set search_path = ''
as $$
declare
  v_group_id uuid := app_private.group_id_for_token(p_token);
  v_row public.members;
begin
  if p_id is null then
    insert into public.members (group_id, name, active)
    values (v_group_id, btrim(p_name), coalesce(p_active, true))
    returning * into v_row;
  else
    update public.members set name = btrim(p_name), active = coalesce(p_active, active)
    where id = p_id and group_id = v_group_id
    returning * into v_row;
    if not found then raise exception 'Member not found'; end if;
  end if;
  return json_build_object('id', v_row.id, 'group_id', v_row.group_id, 'name', v_row.name,
    'active', v_row.active, 'user_id', v_row.user_id);
end;
$$;

create function public.delete_member(p_token text, p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_group_id uuid := app_private.group_id_for_token(p_token);
begin
  delete from public.members where id = p_id and group_id = v_group_id;
  if not found then raise exception 'Member not found'; end if;
end;
$$;

create function public.save_gym(p_token text, p_id uuid, p_name text, p_default_validity_days integer)
returns json
language plpgsql security definer set search_path = ''
as $$
declare
  v_group_id uuid := app_private.group_id_for_token(p_token);
  v_row public.gyms;
begin
  if p_id is null then
    insert into public.gyms (group_id, name, default_validity_days)
    values (v_group_id, btrim(p_name), p_default_validity_days)
    returning * into v_row;
  else
    update public.gyms set name = btrim(p_name), default_validity_days = p_default_validity_days
    where id = p_id and group_id = v_group_id
    returning * into v_row;
    if not found then raise exception 'Gym not found'; end if;
  end if;
  return json_build_object('id', v_row.id, 'group_id', v_row.group_id, 'name', v_row.name,
    'default_validity_days', v_row.default_validity_days);
end;
$$;

create function public.delete_gym(p_token text, p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_group_id uuid := app_private.group_id_for_token(p_token);
begin
  delete from public.gyms where id = p_id and group_id = v_group_id;
  if not found then raise exception 'Gym not found'; end if;
end;
$$;

-- An outlet stays with its gym: on update only the name changes.
create function public.save_outlet(p_token text, p_id uuid, p_gym_id uuid, p_name text)
returns json
language plpgsql security definer set search_path = ''
as $$
declare
  v_group_id uuid := app_private.group_id_for_token(p_token);
  v_row public.outlets;
begin
  if p_id is null then
    if not exists (select 1 from public.gyms y where y.id = p_gym_id and y.group_id = v_group_id) then
      raise exception 'Gym not found';
    end if;
    insert into public.outlets (gym_id, name) values (p_gym_id, btrim(p_name)) returning * into v_row;
  else
    update public.outlets o set name = btrim(p_name)
    where o.id = p_id
      and exists (select 1 from public.gyms y where y.id = o.gym_id and y.group_id = v_group_id)
    returning * into v_row;
    if not found then raise exception 'Outlet not found'; end if;
  end if;
  return json_build_object('id', v_row.id, 'gym_id', v_row.gym_id, 'name', v_row.name);
end;
$$;

create function public.delete_outlet(p_token text, p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_group_id uuid := app_private.group_id_for_token(p_token);
begin
  delete from public.outlets o
  where o.id = p_id
    and exists (select 1 from public.gyms y where y.id = o.gym_id and y.group_id = v_group_id);
  if not found then raise exception 'Outlet not found'; end if;
end;
$$;

create function public.save_purchase(
  p_token text, p_id uuid, p_gym_id uuid, p_outlet_id uuid, p_owner_id uuid,
  p_purchased_on date, p_pass_count integer, p_total_price_cents integer, p_expires_on date)
returns json
language plpgsql security definer set search_path = ''
as $$
declare
  v_group_id uuid := app_private.group_id_for_token(p_token);
  v_row public.purchases;
begin
  if p_id is null then
    insert into public.purchases
      (group_id, gym_id, outlet_id, owner_id, purchased_on, pass_count, total_price_cents, expires_on)
    values
      (v_group_id, p_gym_id, p_outlet_id, p_owner_id, p_purchased_on, p_pass_count, p_total_price_cents, p_expires_on)
    returning * into v_row;
  else
    update public.purchases set
      gym_id = p_gym_id, outlet_id = p_outlet_id, owner_id = p_owner_id, purchased_on = p_purchased_on,
      pass_count = p_pass_count, total_price_cents = p_total_price_cents, expires_on = p_expires_on
    where id = p_id and group_id = v_group_id
    returning * into v_row;
    if not found then raise exception 'Purchase not found'; end if;
  end if;
  return row_to_json(v_row);
end;
$$;

create function public.delete_purchase(p_token text, p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_group_id uuid := app_private.group_id_for_token(p_token);
begin
  delete from public.purchases where id = p_id and group_id = v_group_id;
  if not found then raise exception 'Purchase not found'; end if;
end;
$$;

create function public.save_use(
  p_token text, p_id uuid, p_gym_id uuid, p_outlet_id uuid, p_owner_id uuid, p_used_by_id uuid,
  p_used_on date, p_pass_count integer)
returns json
language plpgsql security definer set search_path = ''
as $$
declare
  v_group_id uuid := app_private.group_id_for_token(p_token);
  v_row public.uses;
begin
  if p_id is null then
    insert into public.uses (group_id, gym_id, outlet_id, owner_id, used_by_id, used_on, pass_count)
    values (v_group_id, p_gym_id, p_outlet_id, p_owner_id, p_used_by_id, p_used_on, p_pass_count)
    returning * into v_row;
  else
    update public.uses set
      gym_id = p_gym_id, outlet_id = p_outlet_id, owner_id = p_owner_id, used_by_id = p_used_by_id,
      used_on = p_used_on, pass_count = p_pass_count
    where id = p_id and group_id = v_group_id
    returning * into v_row;
    if not found then raise exception 'Use not found'; end if;
  end if;
  return row_to_json(v_row);
end;
$$;

create function public.delete_use(p_token text, p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_group_id uuid := app_private.group_id_for_token(p_token);
begin
  delete from public.uses where id = p_id and group_id = v_group_id;
  if not found then raise exception 'Use not found'; end if;
end;
$$;

create function public.save_repayment(
  p_token text, p_id uuid, p_from_member_id uuid, p_to_member_id uuid, p_amount_cents integer, p_paid_on date)
returns json
language plpgsql security definer set search_path = ''
as $$
declare
  v_group_id uuid := app_private.group_id_for_token(p_token);
  v_row public.repayments;
begin
  if p_id is null then
    insert into public.repayments (group_id, from_member_id, to_member_id, amount_cents, paid_on)
    values (v_group_id, p_from_member_id, p_to_member_id, p_amount_cents, p_paid_on)
    returning * into v_row;
  else
    update public.repayments set
      from_member_id = p_from_member_id, to_member_id = p_to_member_id,
      amount_cents = p_amount_cents, paid_on = p_paid_on
    where id = p_id and group_id = v_group_id
    returning * into v_row;
    if not found then raise exception 'Repayment not found'; end if;
  end if;
  return row_to_json(v_row);
end;
$$;

create function public.delete_repayment(p_token text, p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_group_id uuid := app_private.group_id_for_token(p_token);
begin
  delete from public.repayments where id = p_id and group_id = v_group_id;
  if not found then raise exception 'Repayment not found'; end if;
end;
$$;

-- Functions are executable by everyone by default; make the grant explicit
-- instead: only the two API roles, and only these functions.
do $$
declare
  v_fn regprocedure;
begin
  for v_fn in
    select p.oid::regprocedure
    from pg_catalog.pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in (
        'create_group', 'get_group_data',
        'save_member', 'delete_member', 'save_gym', 'delete_gym', 'save_outlet', 'delete_outlet',
        'save_purchase', 'delete_purchase', 'save_use', 'delete_use', 'save_repayment', 'delete_repayment')
  loop
    execute format('revoke all on function %s from public', v_fn);
    execute format('grant execute on function %s to anon, authenticated', v_fn);
  end loop;
end;
$$;
