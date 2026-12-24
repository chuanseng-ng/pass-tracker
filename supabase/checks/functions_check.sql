-- Checks for the access model and the token functions.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f supabase/checks/functions_check.sql
--
-- Connect as a superuser (the default `postgres` user of the local Supabase
-- database, or of a plain local PostgreSQL). Everything runs in one
-- transaction that is rolled back, so no data is left behind. Any failed
-- check raises an error and stops the script; "ALL SQL CHECKS PASSED" prints
-- only if every check held.

\o /dev/null
begin;

create function pg_temp.expect_error(p_sql text, p_label text) returns void
language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    raise notice 'ok - % (rejected: %)', p_label, sqlerrm;
    return;
  end;
  raise exception 'FAILED - %: statement succeeded but should have been rejected', p_label;
end;
$$;

create function pg_temp.check_true(p_ok boolean, p_label text) returns void
language plpgsql as $$
begin
  if p_ok is not true then
    raise exception 'FAILED - %', p_label;
  end if;
  raise notice 'ok - %', p_label;
end;
$$;

create temp table t (k text primary key, v text) on commit drop;
grant all on t to anon;

-- Shorthand for a value remembered in t.
create function pg_temp.v(p_k text) returns text
language sql as $$ select v from t where k = p_k $$;

-- Everything below runs as the anonymous API role, like the browser does.
set local role anon;

-- 1. Tables are closed to the anonymous role.
select pg_temp.expect_error('select count(*) from public.groups', 'anon cannot select groups');
select pg_temp.expect_error('select count(*) from public.members', 'anon cannot select members');
select pg_temp.expect_error('select count(*) from public.gyms', 'anon cannot select gyms');
select pg_temp.expect_error('select count(*) from public.outlets', 'anon cannot select outlets');
select pg_temp.expect_error('select count(*) from public.purchases', 'anon cannot select purchases');
select pg_temp.expect_error('select count(*) from public.uses', 'anon cannot select uses');
select pg_temp.expect_error('select count(*) from public.repayments', 'anon cannot select repayments');
select pg_temp.expect_error('select count(*) from public.sessions', 'anon cannot select sessions');
select pg_temp.expect_error('select count(*) from public.session_attendees', 'anon cannot select session_attendees');
select pg_temp.expect_error('delete from public.sessions', 'anon cannot delete sessions');
select pg_temp.expect_error(
  $$update public.session_attendees set status = 'going'$$, 'anon cannot update session_attendees');
select pg_temp.expect_error(
  $$insert into public.groups (name, share_token) values ('x', repeat('a', 64))$$, 'anon cannot insert groups');
select pg_temp.expect_error('update public.purchases set pass_count = 1', 'anon cannot update purchases');
select pg_temp.expect_error('delete from public.uses', 'anon cannot delete uses');
select pg_temp.expect_error(
  $$select app_private.group_id_for_token('x')$$, 'anon cannot call the private token helper');

-- 2. Creating groups.
insert into t select 'tok_a', public.create_group('Test group A', array['Ana', 'Ben', ' ', 'Cho']) ->> 'share_token';
insert into t select 'tok_b', public.create_group('Test group B', array['Dee']) ->> 'share_token';

select pg_temp.check_true(length((select v from t where k = 'tok_a')) = 64, 'share token is 64 characters');
select pg_temp.check_true(
  (select v from t where k = 'tok_a') <> (select v from t where k = 'tok_b'), 'each group gets its own token');
select pg_temp.check_true(
  (select json_agg(m ->> 'name')::text
   from json_array_elements(public.get_group_data((select v from t where k = 'tok_a')) -> 'members') m)
  = '["Ana", "Ben", "Cho"]', 'members are created in order and blank names are skipped');
select pg_temp.check_true(
  public.get_group_data((select v from t where k = 'tok_a')) -> 'group' ->> 'currency' = 'SGD',
  'currency defaults to SGD');
select pg_temp.expect_error($$select public.create_group('  ', array['Ana'])$$, 'blank group name is rejected');

-- 2b. Choosing the main currency. (The create_group calls above use the old
-- argument list with no currency, which must keep working for phones still
-- running the previous version of the app.)
insert into t select 'tok_c', public.create_group('Test group C', array['Eli', 'Fay'], 'myr') ->> 'share_token';
select pg_temp.check_true(
  public.get_group_data((select v from t where k = 'tok_c')) -> 'group' ->> 'currency' = 'MYR',
  'a group can be created with a main currency, stored in upper case');
select pg_temp.check_true(
  public.create_group('Test group D', array['Gus'], null) ->> 'currency' = 'SGD'
  and public.create_group('Test group E', array['Hal'], '  ') ->> 'currency' = 'SGD',
  'a missing or blank main currency means SGD');
select pg_temp.check_true(
  public.create_group(p_name => 'Test group F', p_member_names => array['Ivy']) ->> 'currency' = 'SGD',
  'create_group still works by name without a currency, as the previous app calls it');
select pg_temp.expect_error(
  $$select public.create_group('Test group G', array['Jon'], 'dollars')$$, 'a main currency that is not a three-letter code is rejected');
select pg_temp.expect_error(
  $$select public.create_group('Test group G', array['Jon'], 'S$1')$$, 'a main currency with symbols or digits is rejected');
select pg_temp.check_true(
  (select count(*) = 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'create_group'),
  'only one create_group exists (the old signature was dropped)');

-- 3. A wrong token gets nothing.
select pg_temp.expect_error($$select public.get_group_data('not-a-real-token')$$, 'unknown token cannot read');
select pg_temp.expect_error($$select public.get_group_data(null)$$, 'null token cannot read');
select pg_temp.expect_error(
  $$select public.save_member('not-a-real-token', null, 'Eve', true)$$, 'unknown token cannot write');

-- 4. Members, gyms, outlets.
insert into t
select 'ana', m ->> 'id' from json_array_elements(public.get_group_data((select v from t where k = 'tok_a')) -> 'members') m
where m ->> 'name' = 'Ana';
insert into t
select 'ben', m ->> 'id' from json_array_elements(public.get_group_data((select v from t where k = 'tok_a')) -> 'members') m
where m ->> 'name' = 'Ben';
insert into t
select 'dee', m ->> 'id' from json_array_elements(public.get_group_data((select v from t where k = 'tok_b')) -> 'members') m
where m ->> 'name' = 'Dee';

insert into t select 'gym', public.save_gym((select v from t where k = 'tok_a'), null, 'Boulder One', 90) ->> 'id';
insert into t select 'gym2', public.save_gym((select v from t where k = 'tok_a'), null, 'Boulder Two', null) ->> 'id';
insert into t select 'gym_b', public.save_gym((select v from t where k = 'tok_b'), null, 'Boulder One', null) ->> 'id';
insert into t select 'outlet',
  public.save_outlet((select v from t where k = 'tok_a'), null, (select v from t where k = 'gym')::uuid, 'East') ->> 'id';
insert into t select 'outlet2',
  public.save_outlet((select v from t where k = 'tok_a'), null, (select v from t where k = 'gym2')::uuid, 'East') ->> 'id';
select pg_temp.check_true(true, 'the same outlet name can exist under two gyms');

select pg_temp.expect_error(
  format($$select public.save_outlet(%L, null, %L, 'East')$$, (select v from t where k = 'tok_a'), (select v from t where k = 'gym')),
  'duplicate outlet name in one gym is rejected');
select pg_temp.expect_error(
  format($$select public.save_gym(%L, null, 'boulder one', null)$$, (select v from t where k = 'tok_a')),
  'duplicate gym name in one group is rejected');
select pg_temp.expect_error(
  format($$select public.save_outlet(%L, null, %L, 'West')$$, (select v from t where k = 'tok_b'), (select v from t where k = 'gym')),
  'cannot add an outlet to another group''s gym');
select pg_temp.expect_error(
  format($$select public.save_member(%L, %L, 'Hacked', true)$$, (select v from t where k = 'tok_b'), (select v from t where k = 'ana')),
  'cannot rename another group''s member');

select pg_temp.check_true(
  public.save_member((select v from t where k = 'tok_a'), (select v from t where k = 'ben')::uuid, 'Benny', false) ->> 'active' = 'false',
  'member can be renamed and deactivated');
select pg_temp.check_true(
  public.save_gym((select v from t where k = 'tok_a'), (select v from t where k = 'gym')::uuid, 'Boulder One', 180)
    ->> 'default_validity_days' = '180', 'gym default validity can be changed');

-- 4b. Gym colours. (The save_gym calls above use the old argument list with
-- no colour, which must keep working for phones still running the previous
-- version of the app.)
select pg_temp.check_true(
  (select count(*) = 2 and bool_and(y ->> 'color' is null and (y::jsonb ? 'color'))
   from json_array_elements(public.get_group_data((select v from t where k = 'tok_a')) -> 'gyms') y),
  'a gym saved without a colour is on automatic: get_group_data returns color as null');
select pg_temp.check_true(
  public.save_gym((select v from t where k = 'tok_a'), (select v from t where k = 'gym2')::uuid, 'Boulder Two', null, 'teal')
    ->> 'color' = 'teal', 'a gym colour can be saved');
select pg_temp.check_true(
  (select count(*) = 1 from json_array_elements(public.get_group_data((select v from t where k = 'tok_a')) -> 'gyms') y
   where y ->> 'id' = (select v from t where k = 'gym2') and y ->> 'color' = 'teal'),
  'get_group_data returns the saved gym colour');
select pg_temp.expect_error(
  format($$select public.save_gym(%L, %L, 'Boulder Two', null, 'chartreuse')$$,
    (select v from t where k = 'tok_a'), (select v from t where k = 'gym2')),
  'a gym colour outside the palette is rejected');
select pg_temp.expect_error(
  format($$select public.save_gym(%L, %L, 'Boulder Two', null, 'Teal')$$,
    (select v from t where k = 'tok_a'), (select v from t where k = 'gym2')),
  'a gym colour key must be lowercase');
select pg_temp.expect_error(
  format($$select public.save_gym(%L, %L, 'Boulder Two', null, 'teal')$$,
    (select v from t where k = 'tok_b'), (select v from t where k = 'gym2')),
  'cannot colour another group''s gym');
select pg_temp.check_true(
  (select count(*) = 1 from json_array_elements(public.get_group_data((select v from t where k = 'tok_a')) -> 'gyms') y
   where y ->> 'id' = (select v from t where k = 'gym2') and y ->> 'color' = 'teal'),
  'a rejected colour leaves the saved one in place');
select pg_temp.check_true(
  public.save_gym((select v from t where k = 'tok_a'), (select v from t where k = 'gym2')::uuid, 'Boulder Two', null, '  ')
    ->> 'color' is null, 'a blank gym colour means automatic');
insert into t select 'gym_red', public.save_gym((select v from t where k = 'tok_a'), null, 'Boulder Red', 30, 'red') ->> 'id';
select pg_temp.check_true(
  (select count(*) = 1 from json_array_elements(public.get_group_data((select v from t where k = 'tok_a')) -> 'gyms') y
   where y ->> 'id' = (select v from t where k = 'gym_red') and y ->> 'color' = 'red'),
  'a new gym can be created with a colour');
select pg_temp.check_true(
  (select r ->> 'color' is null and r ->> 'name' = 'Boulder Red'
   from public.save_gym((select v from t where k = 'tok_a'), (select v from t where k = 'gym_red')::uuid, 'Boulder Red', 30) r),
  'the old save_gym argument list still works and puts the gym on automatic');
-- Remove it so the counts below start from the same rows as before.
select public.delete_gym((select v from t where k = 'tok_a'), (select v from t where k = 'gym_red')::uuid);
select pg_temp.check_true(
  (select count(*) = 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'save_gym'),
  'only one save_gym exists (the old signature was dropped)');

-- 5. Purchases, uses, repayments.
insert into t select 'purchase', public.save_purchase(
  (select v from t where k = 'tok_a'), null, (select v from t where k = 'gym')::uuid, (select v from t where k = 'outlet')::uuid,
  (select v from t where k = 'ana')::uuid, date '2030-01-10', 10, null, null) ->> 'id';
select pg_temp.check_true(
  (public.get_group_data((select v from t where k = 'tok_a')) -> 'purchases' -> 0 ->> 'total_price_cents') is null,
  'purchase can be saved with no price and no expiry');
select pg_temp.check_true(
  public.save_purchase(
    (select v from t where k = 'tok_a'), (select v from t where k = 'purchase')::uuid, (select v from t where k = 'gym')::uuid,
    (select v from t where k = 'outlet')::uuid, (select v from t where k = 'ana')::uuid, date '2030-01-10', 10, 17450, date '2030-07-09')
    ->> 'total_price_cents' = '17450', 'purchase price and expiry can be set later');

insert into t select 'use', public.save_use(
  (select v from t where k = 'tok_a'), null, (select v from t where k = 'gym')::uuid, null,
  (select v from t where k = 'ana')::uuid, (select v from t where k = 'ben')::uuid, date '2030-02-01', 25) ->> 'id';
select pg_temp.check_true(true, 'a use larger than the balance is stored (imports must never fail)');

insert into t select 'repayment', public.save_repayment(
  (select v from t where k = 'tok_a'), null, (select v from t where k = 'ben')::uuid, (select v from t where k = 'ana')::uuid,
  1000, date '2030-02-02') ->> 'id';

select pg_temp.check_true(
  (select json_array_length(d -> 'purchases') = 1 and json_array_length(d -> 'uses') = 1
      and json_array_length(d -> 'repayments') = 1 and json_array_length(d -> 'gyms') = 2
      and json_array_length(d -> 'outlets') = 2 and json_array_length(d -> 'members') = 3
      and d -> 'uses' -> 0 ->> 'used_on' = '2030-02-01'
   from public.get_group_data((select v from t where k = 'tok_a')) d),
  'get_group_data returns every kind of row for the group');
select pg_temp.check_true(
  (select json_array_length(d -> 'purchases') = 0 and json_array_length(d -> 'gyms') = 1
   from public.get_group_data((select v from t where k = 'tok_b')) d),
  'another group sees none of it');

-- 6. Rows cannot cross groups or break the rules.
select pg_temp.expect_error(
  format($$select public.save_purchase(%L, null, %L, null, %L, date '2030-01-10', 5, null, null)$$,
    (select v from t where k = 'tok_b'), (select v from t where k = 'gym'), (select v from t where k = 'dee')),
  'purchase cannot use another group''s gym');
select pg_temp.expect_error(
  format($$select public.save_purchase(%L, null, %L, null, %L, date '2030-01-10', 5, null, null)$$,
    (select v from t where k = 'tok_a'), (select v from t where k = 'gym'), (select v from t where k = 'dee')),
  'purchase cannot be owned by another group''s member');
select pg_temp.expect_error(
  format($$select public.save_purchase(%L, null, %L, %L, %L, date '2030-01-10', 5, null, null)$$,
    (select v from t where k = 'tok_a'), (select v from t where k = 'gym'), (select v from t where k = 'outlet2'),
    (select v from t where k = 'ana')),
  'purchase cannot use an outlet of a different gym');
select pg_temp.expect_error(
  format($$select public.save_purchase(%L, %L, %L, null, %L, date '2030-01-10', 5, null, null)$$,
    (select v from t where k = 'tok_b'), (select v from t where k = 'purchase'), (select v from t where k = 'gym_b'),
    (select v from t where k = 'dee')),
  'cannot edit another group''s purchase');
select pg_temp.expect_error(
  format($$select public.delete_use(%L, %L)$$, (select v from t where k = 'tok_b'), (select v from t where k = 'use')),
  'cannot delete another group''s use');
select pg_temp.expect_error(
  format($$select public.save_use(%L, null, %L, null, %L, %L, date '2030-02-01', 0)$$,
    (select v from t where k = 'tok_a'), (select v from t where k = 'gym'), (select v from t where k = 'ana'),
    (select v from t where k = 'ana')),
  'pass count must be positive');
select pg_temp.expect_error(
  format($$select public.save_purchase(%L, null, %L, null, %L, date '2030-01-10', 5, 100, date '2030-01-09')$$,
    (select v from t where k = 'tok_a'), (select v from t where k = 'gym'), (select v from t where k = 'ana')),
  'expiry cannot be before the purchase date');
select pg_temp.expect_error(
  format($$select public.save_repayment(%L, null, %L, %L, 500, date '2030-02-02')$$,
    (select v from t where k = 'tok_a'), (select v from t where k = 'ana'), (select v from t where k = 'ana')),
  'repayment to yourself is rejected');
select pg_temp.expect_error(
  format($$select public.save_repayment(%L, null, %L, %L, 0, date '2030-02-02')$$,
    (select v from t where k = 'tok_a'), (select v from t where k = 'ana'), (select v from t where k = 'ben')),
  'repayment must be more than zero');
select pg_temp.expect_error(
  format($$select public.delete_member(%L, %L)$$, (select v from t where k = 'tok_a'), (select v from t where k = 'ana')),
  'a member with entries cannot be deleted');
select pg_temp.expect_error(
  format($$select public.delete_gym(%L, %L)$$, (select v from t where k = 'tok_a'), (select v from t where k = 'gym')),
  'a gym with entries cannot be deleted');

-- 7. Updates and deletes.
select pg_temp.check_true(
  public.save_use(
    (select v from t where k = 'tok_a'), (select v from t where k = 'use')::uuid, (select v from t where k = 'gym')::uuid, null,
    (select v from t where k = 'ana')::uuid, (select v from t where k = 'ben')::uuid, date '2030-02-03', 2) ->> 'pass_count' = '2',
  'use can be edited');

-- 7b. Comments, and uses by someone outside the group. (The calls above use
-- the old argument list with no note, which must keep working for phones
-- still running the previous version of the app.)
insert into t select 'outside_use', public.save_use(
  (select v from t where k = 'tok_a'), null, (select v from t where k = 'gym')::uuid, null,
  (select v from t where k = 'ana')::uuid, null, date '2030-02-05', 1, '  Sold to a friend  ') ->> 'id';
select pg_temp.check_true(
  (select count(*) = 1 from json_array_elements(public.get_group_data((select v from t where k = 'tok_a')) -> 'uses') u
   where u ->> 'id' = (select v from t where k = 'outside_use')
     and u ->> 'used_by_id' is null and u ->> 'note' = 'Sold to a friend'),
  'a use by someone outside the group is stored with no climber and a trimmed comment');
select pg_temp.check_true(
  public.save_use(
    (select v from t where k = 'tok_a'), (select v from t where k = 'outside_use')::uuid, (select v from t where k = 'gym')::uuid, null,
    (select v from t where k = 'ana')::uuid, (select v from t where k = 'ben')::uuid, date '2030-02-05', 1, '   ') ->> 'note' is null,
  'a blank comment is stored as none, and the climber can be changed back to a member');
select pg_temp.check_true(
  (public.get_group_data((select v from t where k = 'tok_a')) -> 'uses' -> 0 ->> 'note') is null,
  'a use saved without a comment has none');

-- 7b-2. A use on a pass from outside the group: no pass owner, a member climbing.
insert into t select 'own_pass_use', public.save_use(
  (select v from t where k = 'tok_a'), null, (select v from t where k = 'gym')::uuid, null,
  null, (select v from t where k = 'ben')::uuid, date '2030-02-07', 1, 'Day pass') ->> 'id';
select pg_temp.check_true(
  (select count(*) = 1 from json_array_elements(public.get_group_data((select v from t where k = 'tok_a')) -> 'uses') u
   where u ->> 'id' = (select v from t where k = 'own_pass_use')
     and u ->> 'owner_id' is null and u ->> 'used_by_id' = (select v from t where k = 'ben') and u ->> 'note' = 'Day pass'),
  'a use on a pass from outside the group is stored with no owner and its climber');
select pg_temp.expect_error(
  format($$select public.save_use(%L, null, %L, null, null, null, date '2030-02-07', 1)$$,
         (select v from t where k = 'tok_a'), (select v from t where k = 'gym')),
  'a use with neither a pass owner nor a climber in the group is rejected');
select pg_temp.expect_error(
  format($$select public.save_use(%L, %L, %L, null, null, null, date '2030-02-07', 1)$$,
         (select v from t where k = 'tok_a'), (select v from t where k = 'own_pass_use'), (select v from t where k = 'gym')),
  'an outside-pass use cannot be changed to have no climber either');
select pg_temp.expect_error(
  format($$select public.save_use(%L, null, %L, null, null, %L, date '2030-02-07', 1)$$,
         (select v from t where k = 'tok_a'), (select v from t where k = 'gym'), (select v from t where k = 'dee')),
  'an outside-pass use still cannot name a climber from another group');
select pg_temp.check_true(
  public.save_use(
    (select v from t where k = 'tok_a'), (select v from t where k = 'own_pass_use')::uuid, (select v from t where k = 'gym')::uuid, null,
    (select v from t where k = 'ana')::uuid, (select v from t where k = 'ben')::uuid, date '2030-02-07', 1) ->> 'owner_id'
    = (select v from t where k = 'ana'),
  'an outside-pass use can be changed to a group pass');
select pg_temp.check_true(
  public.save_use(
    (select v from t where k = 'tok_a'), (select v from t where k = 'own_pass_use')::uuid, (select v from t where k = 'gym')::uuid, null,
    null, (select v from t where k = 'ben')::uuid, date '2030-02-07', 1) ->> 'owner_id' is null,
  'and back to a pass from outside the group');
select public.delete_use((select v from t where k = 'tok_a'), (select v from t where k = 'own_pass_use')::uuid);
select pg_temp.check_true(
  (select count(*) = 0 from json_array_elements(public.get_group_data((select v from t where k = 'tok_a')) -> 'uses') u
   where u ->> 'id' = (select v from t where k = 'own_pass_use')),
  'an outside-pass use can be deleted');
select pg_temp.expect_error(
  format($$select public.save_use(%L, null, %L, null, %L, null, date '2030-02-06', 1, %L)$$,
    (select v from t where k = 'tok_a'), (select v from t where k = 'gym'), (select v from t where k = 'ana'), repeat('x', 201)),
  'a comment longer than 200 characters is rejected');
insert into t select 'long_use', public.save_use(
  (select v from t where k = 'tok_a'), null, (select v from t where k = 'gym')::uuid, null,
  (select v from t where k = 'ana')::uuid, null, date '2030-02-06', 1, repeat('x', 200)) ->> 'id';
select pg_temp.check_true(
  (select v from t where k = 'long_use') is not null, 'a comment of exactly 200 characters is accepted');
select pg_temp.expect_error(
  format($$select public.save_use(%L, null, %L, null, %L, %L, date '2030-02-06', 1, 'x')$$,
    (select v from t where k = 'tok_a'), (select v from t where k = 'gym'), (select v from t where k = 'ana'), gen_random_uuid()),
  'a climber who is not a member of the group is still rejected');
-- Remove these two so the delete checks below start from the same rows as before.
select public.delete_use((select v from t where k = 'tok_a'), (select v from t where k = 'outside_use')::uuid);
select public.delete_use((select v from t where k = 'tok_a'), (select v from t where k = 'long_use')::uuid);
select pg_temp.check_true(
  public.save_repayment(
    (select v from t where k = 'tok_a'), (select v from t where k = 'repayment')::uuid, (select v from t where k = 'ben')::uuid,
    (select v from t where k = 'ana')::uuid, 1500, date '2030-02-04') ->> 'amount_cents' = '1500',
  'repayment can be edited');

select public.delete_repayment((select v from t where k = 'tok_a'), (select v from t where k = 'repayment')::uuid);
select public.delete_use((select v from t where k = 'tok_a'), (select v from t where k = 'use')::uuid);
select public.delete_purchase((select v from t where k = 'tok_a'), (select v from t where k = 'purchase')::uuid);
select public.delete_outlet((select v from t where k = 'tok_a'), (select v from t where k = 'outlet')::uuid);
select public.delete_gym((select v from t where k = 'tok_a'), (select v from t where k = 'gym')::uuid);
select public.delete_member((select v from t where k = 'tok_a'), (select v from t where k = 'ben')::uuid);
select pg_temp.check_true(
  (select json_array_length(d -> 'purchases') = 0 and json_array_length(d -> 'uses') = 0
      and json_array_length(d -> 'repayments') = 0 and json_array_length(d -> 'gyms') = 1
      and json_array_length(d -> 'outlets') = 1 and json_array_length(d -> 'members') = 2
   from public.get_group_data((select v from t where k = 'tok_a')) d),
  'rows can be deleted once nothing refers to them');
select pg_temp.expect_error(
  format($$select public.delete_use(%L, %L)$$, (select v from t where k = 'tok_a'), (select v from t where k = 'use')),
  'deleting a missing row reports it');

-- 7c. Currencies: a main currency per group (MYR in group C), a currency per
-- gym, a currency per repayment, and the guards that stop amounts being
-- relabelled. Amounts are whole minor units of the row's currency.
insert into t
select 'eli', m ->> 'id' from json_array_elements(public.get_group_data((select v from t where k = 'tok_c')) -> 'members') m
where m ->> 'name' = 'Eli';
insert into t
select 'fay', m ->> 'id' from json_array_elements(public.get_group_data((select v from t where k = 'tok_c')) -> 'members') m
where m ->> 'name' = 'Fay';

-- 7c/a. A gym's currency.
insert into t select 'gym_home', public.save_gym((select v from t where k = 'tok_c'), null, 'Home Wall', 90) ->> 'id';
insert into t select 'gym_old5', public.save_gym((select v from t where k = 'tok_c'), null, 'Side Wall', null, 'teal') ->> 'id';
select pg_temp.check_true(
  (select count(*) = 2 and bool_and(y ->> 'currency' is null and (y::jsonb ? 'currency'))
   from json_array_elements(public.get_group_data((select v from t where k = 'tok_c')) -> 'gyms') y),
  'both older save_gym argument lists still work, and such a gym uses the group currency: get_group_data returns currency as null');
insert into t select 'gym_jp',
  public.save_gym((select v from t where k = 'tok_c'), null, 'Tokyo Wall', null, null, ' jpy ') ->> 'id';
select pg_temp.check_true(
  (select count(*) = 1 from json_array_elements(public.get_group_data((select v from t where k = 'tok_c')) -> 'gyms') y
   where y ->> 'id' = (select v from t where k = 'gym_jp') and y ->> 'currency' = 'JPY'),
  'a new gym can be given its own currency, stored trimmed and in upper case, and get_group_data returns it');
select pg_temp.expect_error(
  format($$select public.save_gym(%L, %L, 'Tokyo Wall', null, null, 'yen!')$$,
    (select v from t where k = 'tok_c'), (select v from t where k = 'gym_jp')),
  'a gym currency that is not a three-letter code is rejected');
select pg_temp.expect_error(
  format($$select public.save_gym(%L, %L, 'Tokyo Wall', null, null, 'THB')$$,
    (select v from t where k = 'tok_a'), (select v from t where k = 'gym_jp')),
  'cannot change the currency of another group''s gym');
select pg_temp.check_true(
  (select r ->> 'currency' = 'JPY' and r ->> 'name' = 'Tokyo Wall 2'
   from public.save_gym((select v from t where k = 'tok_c'), (select v from t where k = 'gym_jp')::uuid, 'Tokyo Wall 2', null) r),
  'saving a gym with the oldest argument list keeps its currency (an old phone cannot reset it)');
select pg_temp.check_true(
  (select r ->> 'currency' = 'JPY' and r ->> 'color' = 'red'
   from public.save_gym((select v from t where k = 'tok_c'), (select v from t where k = 'gym_jp')::uuid, 'Tokyo Wall', null, 'red') r),
  'saving a gym with the previous argument list (colour, no currency) keeps its currency too');
select pg_temp.check_true(
  public.save_gym((select v from t where k = 'tok_c'), (select v from t where k = 'gym_old5')::uuid, 'Side Wall', null, 'teal', 'THB')
    ->> 'currency' = 'THB'
  and public.save_gym((select v from t where k = 'tok_c'), (select v from t where k = 'gym_old5')::uuid, 'Side Wall', null, 'teal', '')
    ->> 'currency' is null,
  'a gym with no priced purchase can change currency, and a blank currency puts it back on the group currency');

-- 7c/b. Guard (a): a gym with a priced purchase keeps its currency.
insert into t select 'buy_jp', public.save_purchase(
  (select v from t where k = 'tok_c'), null, (select v from t where k = 'gym_jp')::uuid, null,
  (select v from t where k = 'eli')::uuid, date '2030-03-01', 5, null, null) ->> 'id';
select pg_temp.check_true(
  public.save_gym((select v from t where k = 'tok_c'), (select v from t where k = 'gym_jp')::uuid, 'Tokyo Wall', null, null, 'KRW')
    ->> 'currency' = 'KRW'
  and public.save_gym((select v from t where k = 'tok_c'), (select v from t where k = 'gym_jp')::uuid, 'Tokyo Wall', null, null, 'JPY')
    ->> 'currency' = 'JPY',
  'a purchase with no price does not lock the gym currency');
select pg_temp.check_true(
  public.save_purchase(
    (select v from t where k = 'tok_c'), (select v from t where k = 'buy_jp')::uuid, (select v from t where k = 'gym_jp')::uuid, null,
    (select v from t where k = 'eli')::uuid, date '2030-03-01', 5, 15000, null) ->> 'total_price_cents' = '15000',
  'a price in a zero-decimal currency is stored as whole units (15000 = 15,000 yen)');
select pg_temp.expect_error(
  format($$select public.save_gym(%L, %L, 'Tokyo Wall', null, null, 'KRW')$$,
    (select v from t where k = 'tok_c'), (select v from t where k = 'gym_jp')),
  'guard (a): a gym with a priced purchase cannot change to another currency');
select pg_temp.expect_error(
  format($$select public.save_gym(%L, %L, 'Tokyo Wall', null, null, '')$$,
    (select v from t where k = 'tok_c'), (select v from t where k = 'gym_jp')),
  'guard (a): a gym with a priced purchase cannot be put back on the group currency');
select pg_temp.check_true(
  (select count(*) = 1 from json_array_elements(public.get_group_data((select v from t where k = 'tok_c')) -> 'gyms') y
   where y ->> 'id' = (select v from t where k = 'gym_jp') and y ->> 'currency' = 'JPY' and y ->> 'name' = 'Tokyo Wall'),
  'a refused currency change leaves the gym as it was');
select pg_temp.check_true(
  (select r ->> 'currency' = 'JPY' and r ->> 'name' = 'Tokyo Dome Wall' and r ->> 'default_validity_days' = '60'
   from public.save_gym((select v from t where k = 'tok_c'), (select v from t where k = 'gym_jp')::uuid, 'Tokyo Dome Wall', 60, null, 'jpy') r),
  'a locked gym can still be renamed and edited when the same currency is sent');
select pg_temp.check_true(
  public.save_gym((select v from t where k = 'tok_c'), (select v from t where k = 'gym_jp')::uuid, 'Tokyo Wall', null) ->> 'currency' = 'JPY',
  'a locked gym can still be saved with the oldest argument list');

-- 7c/b2. Guard (c): a priced purchase cannot move to a gym in another currency.
-- Group C's main currency is MYR; Home Wall and Side Wall use it, Tokyo Wall is JPY.
insert into t select 'buy_move', public.save_purchase(
  (select v from t where k = 'tok_c'), null, (select v from t where k = 'gym_jp')::uuid, null,
  (select v from t where k = 'eli')::uuid, date '2030-03-02', 3, 9000, null) ->> 'id';
select pg_temp.expect_error(
  format($$select public.save_purchase(%L, %L, %L, null, %L, date '2030-03-02', 3, 9000, null)$$,
    (select v from t where k = 'tok_c'), (select v from t where k = 'buy_move'), (select v from t where k = 'gym_home'),
    (select v from t where k = 'eli')),
  'guard (c): a priced purchase cannot move to a gym in another currency with its price');
select pg_temp.expect_error(
  format($$select public.save_purchase(%L, %L, %L, null, %L, date '2030-03-02', 3, 500, null)$$,
    (select v from t where k = 'tok_c'), (select v from t where k = 'buy_move'), (select v from t where k = 'gym_home'),
    (select v from t where k = 'eli')),
  'guard (c): nor with a different price sent in the same save');
select pg_temp.check_true(
  (select count(*) = 1 from json_array_elements(public.get_group_data((select v from t where k = 'tok_c')) -> 'purchases') p
   where p ->> 'id' = (select v from t where k = 'buy_move')
     and p ->> 'gym_id' = (select v from t where k = 'gym_jp') and p ->> 'total_price_cents' = '9000'),
  'a refused move leaves the purchase at its gym with its price');
select pg_temp.check_true(
  public.save_purchase(
    (select v from t where k = 'tok_c'), (select v from t where k = 'buy_move')::uuid, (select v from t where k = 'gym_jp')::uuid, null,
    (select v from t where k = 'eli')::uuid, date '2030-03-03', 4, 9500, null) ->> 'total_price_cents' = '9500',
  'a priced purchase can still be edited, price included, while it stays at its gym');
insert into t select 'buy_same', public.save_purchase(
  (select v from t where k = 'tok_c'), null, (select v from t where k = 'gym_home')::uuid, null,
  (select v from t where k = 'eli')::uuid, date '2030-03-02', 2, 1000, null) ->> 'id';
select pg_temp.check_true(
  (select r ->> 'gym_id' = (select v from t where k = 'gym_old5') and r ->> 'total_price_cents' = '1000'
   from public.save_purchase(
     (select v from t where k = 'tok_c'), (select v from t where k = 'buy_same')::uuid, (select v from t where k = 'gym_old5')::uuid, null,
     (select v from t where k = 'eli')::uuid, date '2030-03-02', 2, 1000, null) r),
  'a priced purchase can move between gyms that share a currency');
select pg_temp.check_true(
  (select r ->> 'gym_id' = (select v from t where k = 'gym_home') and r ->> 'total_price_cents' is null
   from public.save_purchase(
     (select v from t where k = 'tok_c'), (select v from t where k = 'buy_move')::uuid, (select v from t where k = 'gym_home')::uuid, null,
     (select v from t where k = 'eli')::uuid, date '2030-03-03', 4, null, null) r),
  'the move is allowed when the price is cleared in the same save');
select pg_temp.check_true(
  (select r ->> 'gym_id' = (select v from t where k = 'gym_jp') and r ->> 'total_price_cents' = '7000'
   from public.save_purchase(
     (select v from t where k = 'tok_c'), (select v from t where k = 'buy_move')::uuid, (select v from t where k = 'gym_jp')::uuid, null,
     (select v from t where k = 'eli')::uuid, date '2030-03-03', 4, 7000, null) r),
  'a purchase with no price can move to a gym in another currency and take a price there');
select pg_temp.expect_error(
  format($$select public.save_purchase(%L, %L, %L, null, %L, date '2030-03-03', 4, 7000, null)$$,
    (select v from t where k = 'tok_c'), (select v from t where k = 'buy_move'), (select v from t where k = 'gym'),
    (select v from t where k = 'eli')),
  'a purchase still cannot be moved to another group''s gym');
-- Remove these two so the checks below start from the same rows as before.
select public.delete_purchase((select v from t where k = 'tok_c'), (select v from t where k = 'buy_move')::uuid);
select public.delete_purchase((select v from t where k = 'tok_c'), (select v from t where k = 'buy_same')::uuid);

-- 7c/c. A repayment's currency.
insert into t select 'pay_old', public.save_repayment(
  (select v from t where k = 'tok_c'), null, (select v from t where k = 'fay')::uuid, (select v from t where k = 'eli')::uuid,
  2500, date '2030-03-05') ->> 'id';
select pg_temp.check_true(
  (select count(*) = 1 and bool_and(r ->> 'currency' is null and (r::jsonb ? 'currency'))
   from json_array_elements(public.get_group_data((select v from t where k = 'tok_c')) -> 'repayments') r),
  'the old save_repayment argument list still works and records the group currency: currency comes back as null');
insert into t select 'pay_jp', public.save_repayment(
  (select v from t where k = 'tok_c'), null, (select v from t where k = 'fay')::uuid, (select v from t where k = 'eli')::uuid,
  3000, date '2030-03-06', 'jpy') ->> 'id';
select pg_temp.check_true(
  (select count(*) = 1 from json_array_elements(public.get_group_data((select v from t where k = 'tok_c')) -> 'repayments') r
   where r ->> 'id' = (select v from t where k = 'pay_jp') and r ->> 'currency' = 'JPY' and r ->> 'amount_cents' = '3000'),
  'a repayment can be recorded in another currency, and get_group_data returns it');
select pg_temp.check_true(
  public.save_repayment(
    (select v from t where k = 'tok_c'), null, (select v from t where k = 'fay')::uuid, (select v from t where k = 'eli')::uuid,
    100, date '2030-03-07', 'MYR') ->> 'currency' is null
  and public.save_repayment(
    (select v from t where k = 'tok_c'), null, (select v from t where k = 'fay')::uuid, (select v from t where k = 'eli')::uuid,
    100, date '2030-03-07', '') ->> 'currency' is null,
  'a repayment in the group''s main currency is stored with no currency, whether sent by code or blank');
select pg_temp.expect_error(
  format($$select public.save_repayment(%L, null, %L, %L, 100, date '2030-03-07', 'ringgit')$$,
    (select v from t where k = 'tok_c'), (select v from t where k = 'fay'), (select v from t where k = 'eli')),
  'a repayment currency that is not a three-letter code is rejected');
select pg_temp.check_true(
  (select r ->> 'currency' = 'JPY' and r ->> 'amount_cents' = '3500'
   from public.save_repayment(
     (select v from t where k = 'tok_c'), (select v from t where k = 'pay_jp')::uuid, (select v from t where k = 'fay')::uuid,
     (select v from t where k = 'eli')::uuid, 3500, date '2030-03-06') r),
  'editing a repayment with the old argument list keeps its currency');
select pg_temp.check_true(
  public.save_repayment(
    (select v from t where k = 'tok_c'), (select v from t where k = 'pay_jp')::uuid, (select v from t where k = 'fay')::uuid,
    (select v from t where k = 'eli')::uuid, 3500, date '2030-03-06', 'KRW') ->> 'currency' = 'KRW'
  and public.save_repayment(
    (select v from t where k = 'tok_c'), (select v from t where k = 'pay_jp')::uuid, (select v from t where k = 'fay')::uuid,
    (select v from t where k = 'eli')::uuid, 3500, date '2030-03-06', 'JPY') ->> 'currency' = 'JPY',
  'a repayment''s currency can be changed by editing it');
select pg_temp.expect_error(
  format($$select public.save_repayment(%L, %L, %L, %L, 1, date '2030-03-06', 'SGD')$$,
    (select v from t where k = 'tok_a'), (select v from t where k = 'pay_jp'), (select v from t where k = 'ana'),
    (select v from t where k = 'dee')),
  'cannot edit another group''s repayment through the new argument list');

-- 7c/d. Guard (b): the main currency is fixed once anything is recorded in it.
select pg_temp.expect_error($$select public.set_group_currency('not-a-real-token', 'SGD')$$, 'unknown token cannot change a currency');
select pg_temp.expect_error(
  format($$select public.set_group_currency(%L, 'sg')$$, (select v from t where k = 'tok_c')),
  'a main currency that is not a three-letter code is rejected');
select pg_temp.expect_error(
  format($$select public.set_group_currency(%L, null)$$, (select v from t where k = 'tok_c')),
  'a missing main currency is rejected');
select pg_temp.expect_error(
  format($$select public.set_group_currency(%L, 'SGD')$$, (select v from t where k = 'tok_c')),
  'guard (b): the main currency cannot change while a repayment is recorded in it');
select pg_temp.check_true(
  public.set_group_currency((select v from t where k = 'tok_c'), 'myr') ->> 'currency' = 'MYR',
  'setting the main currency to what it already is always succeeds');
-- Remove every repayment in the main currency; the yen one stays.
select public.delete_repayment((select v from t where k = 'tok_c'), (r ->> 'id')::uuid)
from json_array_elements(public.get_group_data((select v from t where k = 'tok_c')) -> 'repayments') r
where r ->> 'currency' is null;
insert into t select 'buy_home', public.save_purchase(
  (select v from t where k = 'tok_c'), null, (select v from t where k = 'gym_home')::uuid, null,
  (select v from t where k = 'eli')::uuid, date '2030-03-02', 10, 20000, null) ->> 'id';
select pg_temp.expect_error(
  format($$select public.set_group_currency(%L, 'SGD')$$, (select v from t where k = 'tok_c')),
  'guard (b): the main currency cannot change while a gym on the group currency has a priced purchase');
select pg_temp.check_true(
  public.get_group_data((select v from t where k = 'tok_c')) -> 'group' ->> 'currency' = 'MYR',
  'a refused change leaves the main currency as it was');
-- Take the price off again: only the yen gym has a priced purchase now.
select public.save_purchase(
  (select v from t where k = 'tok_c'), (select v from t where k = 'buy_home')::uuid, (select v from t where k = 'gym_home')::uuid, null,
  (select v from t where k = 'eli')::uuid, date '2030-03-02', 10, null, null);
select pg_temp.check_true(
  public.set_group_currency((select v from t where k = 'tok_c'), 'SGD') ->> 'currency' = 'SGD',
  'the main currency can change when only unpriced purchases, and priced ones at a gym with its own currency, exist');
select pg_temp.check_true(
  public.get_group_data((select v from t where k = 'tok_c')) -> 'group' ->> 'currency' = 'SGD',
  'get_group_data returns the new main currency');
select pg_temp.check_true(
  (select count(*) = 1 and bool_and(r ->> 'currency' = 'JPY')
   from json_array_elements(public.get_group_data((select v from t where k = 'tok_c')) -> 'repayments') r),
  'changing the main currency leaves a repayment in another currency alone');
select pg_temp.check_true(
  public.set_group_currency((select v from t where k = 'tok_c'), 'JPY') ->> 'currency' = 'JPY',
  'the main currency can change to one a gym and a repayment already use');
select pg_temp.check_true(
  (select count(*) = 1 and bool_and(r ->> 'currency' is null)
   from json_array_elements(public.get_group_data((select v from t where k = 'tok_c')) -> 'repayments') r),
  'a repayment already in the new main currency becomes a main-currency repayment (stored with no currency)');
select pg_temp.expect_error(
  format($$select public.set_group_currency(%L, 'SGD')$$, (select v from t where k = 'tok_c')),
  'and from then on it locks the main currency like any other');
select pg_temp.check_true(
  public.get_group_data((select v from t where k = 'tok_a')) -> 'group' ->> 'currency' = 'SGD'
  and public.get_group_data((select v from t where k = 'tok_b')) -> 'group' ->> 'currency' = 'SGD',
  'other groups'' currencies are untouched');
select pg_temp.expect_error(
  $$select app_private.currency_code('SGD')$$, 'anon cannot call the private currency helper');
select pg_temp.check_true(
  (select count(*) = 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'save_gym')
  and (select count(*) = 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'save_repayment'),
  'only one save_gym and one save_repayment exist (the old signatures were dropped)');

-- 7d. Time zones. (Every create_group and save_gym call above uses an older
-- argument list with no time zone, which must keep working for phones still
-- running the previous version of the app.)
select pg_temp.check_true(
  public.get_group_data(pg_temp.v('tok_a')) -> 'group' ->> 'time_zone' = 'Asia/Singapore'
  and public.get_group_data(pg_temp.v('tok_c')) -> 'group' ->> 'time_zone' = 'Asia/Singapore',
  'a group created with an older argument list gets Asia/Singapore, and get_group_data returns it');
insert into t select 'tok_z', public.create_group('Test group Z', array['Kai', 'Lin'], 'SGD', ' asia/tokyo ') ->> 'share_token';
select pg_temp.check_true(
  public.get_group_data(pg_temp.v('tok_z')) -> 'group' ->> 'time_zone' = 'Asia/Tokyo',
  'a group can be created with a time zone, stored the way PostgreSQL spells it');
select pg_temp.check_true(
  public.create_group('Test group Y', array['Moe'], 'SGD', 'Mars/Olympus') ->> 'time_zone' = 'Asia/Singapore'
  and public.create_group('Test group X', array['Ned'], 'SGD', '  ') ->> 'time_zone' = 'Asia/Singapore'
  and public.create_group('Test group W', array['Oli'], 'SGD', null) ->> 'time_zone' = 'Asia/Singapore',
  'a missing, blank or unknown time zone at creation falls back to Asia/Singapore');
select pg_temp.check_true(
  (select count(*) = 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'create_group'),
  'still only one create_group exists');

-- (get_group_data is STABLE, so it is always asked in a statement of its own,
-- after the change it is checking.)
select pg_temp.check_true(
  public.set_group_time_zone(pg_temp.v('tok_c'), 'Europe/London') ->> 'time_zone' = 'Europe/London',
  'the group time zone can be changed');
select pg_temp.check_true(
  public.get_group_data(pg_temp.v('tok_c')) -> 'group' ->> 'time_zone' = 'Europe/London',
  'get_group_data returns the new group time zone');
select pg_temp.check_true(
  public.set_group_time_zone(pg_temp.v('tok_c'), 'utc') ->> 'time_zone' = 'UTC'
  and public.set_group_time_zone(pg_temp.v('tok_c'), 'Asia/Kolkata') ->> 'time_zone' = 'Asia/Kolkata',
  'UTC and a half-hour zone are accepted, and it can be changed again (no lock)');
select pg_temp.expect_error(
  format($$select public.set_group_time_zone(%L, 'Singapore time')$$, pg_temp.v('tok_c')),
  'an unknown group time zone is rejected');
select pg_temp.expect_error(
  format($$select public.set_group_time_zone(%L, 'posix/Asia/Tokyo')$$, pg_temp.v('tok_c')),
  'a posix/ alias is not accepted as a time zone');
select pg_temp.expect_error(
  format($$select public.set_group_time_zone(%L, null)$$, pg_temp.v('tok_c')), 'a missing group time zone is rejected');
select pg_temp.expect_error(
  $$select public.set_group_time_zone('not-a-real-token', 'Asia/Tokyo')$$, 'unknown token cannot change a time zone');
select pg_temp.check_true(
  public.get_group_data(pg_temp.v('tok_c')) -> 'group' ->> 'time_zone' = 'Asia/Kolkata'
  and public.get_group_data(pg_temp.v('tok_a')) -> 'group' ->> 'time_zone' = 'Asia/Singapore',
  'a rejected change leaves the zone as it was, and other groups'' zones are untouched');
select public.set_group_time_zone(pg_temp.v('tok_c'), 'Asia/Singapore');

select pg_temp.check_true(
  (select count(*) = 3 and bool_and(y ->> 'time_zone' is null and (y::jsonb ? 'time_zone'))
   from json_array_elements(public.get_group_data(pg_temp.v('tok_c')) -> 'gyms') y),
  'gyms saved with older argument lists use the group time zone: get_group_data returns time_zone as null');
select pg_temp.check_true(
  public.save_gym(pg_temp.v('tok_c'), pg_temp.v('gym_jp')::uuid, 'Tokyo Wall', null, null, 'JPY', ' asia/tokyo ')
    ->> 'time_zone' = 'Asia/Tokyo',
  'a gym can be given its own time zone, stored the way PostgreSQL spells it');
select pg_temp.check_true(
  (select count(*) = 1 from json_array_elements(public.get_group_data(pg_temp.v('tok_c')) -> 'gyms') y
   where y ->> 'id' = pg_temp.v('gym_jp') and y ->> 'time_zone' = 'Asia/Tokyo'),
  'get_group_data returns the gym time zone');
select pg_temp.check_true(
  public.save_gym(pg_temp.v('tok_c'), pg_temp.v('gym_jp')::uuid, 'Tokyo Wall', null) ->> 'time_zone' = 'Asia/Tokyo'
  and public.save_gym(pg_temp.v('tok_c'), pg_temp.v('gym_jp')::uuid, 'Tokyo Wall', null, 'red') ->> 'time_zone' = 'Asia/Tokyo'
  and public.save_gym(pg_temp.v('tok_c'), pg_temp.v('gym_jp')::uuid, 'Tokyo Wall', null, null, 'JPY') ->> 'time_zone' = 'Asia/Tokyo',
  'saving a gym with each older argument list keeps its time zone (an old phone cannot reset it)');
select pg_temp.expect_error(
  format($$select public.save_gym(%L, %L, 'Tokyo Wall', null, null, 'JPY', 'Tokyo')$$, pg_temp.v('tok_c'), pg_temp.v('gym_jp')),
  'an unknown gym time zone is rejected');
select pg_temp.expect_error(
  format($$select public.save_gym(%L, %L, 'Tokyo Wall', null, null, 'JPY', 'Asia/Seoul')$$, pg_temp.v('tok_a'), pg_temp.v('gym_jp')),
  'cannot change the time zone of another group''s gym');
insert into t select 'gym_uk',
  public.save_gym(pg_temp.v('tok_c'), null, 'London Wall', null, null, null, 'Europe/London') ->> 'id';
select pg_temp.check_true(
  public.save_gym(pg_temp.v('tok_c'), pg_temp.v('gym_uk')::uuid, 'London Wall', null, null, null, '') ->> 'time_zone' is null,
  'a new gym can be created with a time zone, and a blank one puts it back on the group time zone');
select public.delete_gym(pg_temp.v('tok_c'), pg_temp.v('gym_uk')::uuid);
select pg_temp.check_true(
  (select count(*) = 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'save_gym'),
  'still only one save_gym exists');

-- 7e. Sessions. Group C: Eli and Fay, Home Wall (given an outlet here), Side
-- Wall and Tokyo Wall. Group Z (Kai, Lin) and group B (Dee) are the outsiders.
insert into t
select 'kai', m ->> 'id' from json_array_elements(public.get_group_data(pg_temp.v('tok_z')) -> 'members') m
where m ->> 'name' = 'Kai';
insert into t select 'gym_z', public.save_gym(pg_temp.v('tok_z'), null, 'Zed Wall', null) ->> 'id';
insert into t select 'outlet_home',
  public.save_outlet(pg_temp.v('tok_c'), null, pg_temp.v('gym_home')::uuid, 'North') ->> 'id';
insert into t select 'outlet_side',
  public.save_outlet(pg_temp.v('tok_c'), null, pg_temp.v('gym_old5')::uuid, 'South') ->> 'id';

insert into t select 's_timed', public.save_session(
  pg_temp.v('tok_c'), null, pg_temp.v('gym_home')::uuid, pg_temp.v('outlet_home')::uuid, null, null,
  date '2030-04-06', '19:00', '21:30', '  Dinner after  ', pg_temp.v('eli')::uuid) ->> 'id';
select pg_temp.check_true(
  (select count(*) = 1 from json_array_elements(public.get_group_data(pg_temp.v('tok_c')) -> 'sessions') s
   where s ->> 'id' = pg_temp.v('s_timed') and s ->> 'gym_id' = pg_temp.v('gym_home')
     and s ->> 'outlet_id' = pg_temp.v('outlet_home') and s ->> 'place_name' is null and s ->> 'time_zone' is null
     and s ->> 'session_date' = '2030-04-06' and s ->> 'start_time' = '19:00' and s ->> 'end_time' = '21:30'
     and s ->> 'note' = 'Dinner after' and s ->> 'created_by' = pg_temp.v('eli')),
  'a timed session at a gym and outlet is stored, with times as HH:MM and a trimmed note');
select pg_temp.check_true(
  (select count(*) = 1 and bool_and(a ->> 'member_id' = pg_temp.v('eli') and a ->> 'status' = 'going')
   from json_array_elements(public.get_group_data(pg_temp.v('tok_c')) -> 'session_attendees') a
   where a ->> 'session_id' = pg_temp.v('s_timed')),
  'the creator is marked going by default');

insert into t select 's_day', public.save_session(
  pg_temp.v('tok_c'), null, pg_temp.v('gym_home')::uuid, null, null, null,
  date '2030-04-06', null, null, null, null, array[pg_temp.v('fay'), pg_temp.v('eli'), pg_temp.v('fay')]::uuid[]) ->> 'id';
select pg_temp.check_true(
  (select count(*) = 1 from json_array_elements(public.get_group_data(pg_temp.v('tok_c')) -> 'sessions') s
   where s ->> 'id' = pg_temp.v('s_day') and s ->> 'start_time' is null and s ->> 'end_time' is null
     and s ->> 'note' is null and s ->> 'created_by' is null and s ->> 'outlet_id' is null),
  'a session can be saved with just the day, and a second one on the same day at the same gym is allowed');
select pg_temp.check_true(
  (select count(*) = 2 and bool_and(a ->> 'status' = 'going')
   from json_array_elements(public.get_group_data(pg_temp.v('tok_c')) -> 'session_attendees') a
   where a ->> 'session_id' = pg_temp.v('s_day')),
  'members named as going are marked going, each once');
select pg_temp.check_true(
  public.save_session(
    pg_temp.v('tok_c'), null, pg_temp.v('gym_home')::uuid, null, null, null,
    date '2030-04-07', '08:00', null, null, pg_temp.v('eli')::uuid, array[]::uuid[]) ->> 'end_time' is null,
  'a session can have a start time and no end time');
select pg_temp.check_true(
  (select json_array_length(public.get_group_data(pg_temp.v('tok_c')) -> 'session_attendees') = 3),
  'an empty going list marks nobody, not even the creator');

insert into t select 's_place', public.save_session(
  pg_temp.v('tok_c'), null, null, null, '  Seoul Rock  ', 'asia/seoul',
  date '2030-04-10', '10:00', '12:00', null, pg_temp.v('fay')::uuid) ->> 'id';
select pg_temp.check_true(
  (select count(*) = 1 from json_array_elements(public.get_group_data(pg_temp.v('tok_c')) -> 'sessions') s
   where s ->> 'id' = pg_temp.v('s_place') and s ->> 'gym_id' is null and s ->> 'place_name' = 'Seoul Rock'
     and s ->> 'time_zone' = 'Asia/Seoul'),
  'a session at a one-time place is stored with its trimmed name and its own time zone');
select pg_temp.check_true(
  public.save_session(
    pg_temp.v('tok_c'), null, null, null, 'Somewhere', '', date '2030-04-11', null, null, null) ->> 'time_zone' is null,
  'a one-time place with no time zone uses the group''s, and the creator arguments can be left out');
select pg_temp.check_true(
  public.save_session(
    pg_temp.v('tok_c'), null, pg_temp.v('gym_jp')::uuid, null, null, 'Asia/Seoul', date '2030-04-12', null, null, null)
    ->> 'time_zone' is null,
  'a time zone sent for a gym session is ignored: the gym''s zone applies');
select pg_temp.check_true(
  (select json_array_length(d -> 'sessions') = 6 from public.get_group_data(pg_temp.v('tok_c')) d)
  and (select json_array_length(d -> 'sessions') = 0 and json_array_length(d -> 'session_attendees') = 0
       from public.get_group_data(pg_temp.v('tok_z')) d),
  'get_group_data returns the group''s sessions, and another group sees none of them');
select pg_temp.check_true(
  (select json_agg(s ->> 'id')::text from (
     select s from json_array_elements(public.get_group_data(pg_temp.v('tok_c')) -> 'sessions') s limit 2) x)
  = format('["%s", "%s"]', pg_temp.v('s_timed'), pg_temp.v('s_day')),
  'sessions come back by date, then start time with "time to be decided" last');

-- Rules.
select pg_temp.expect_error(
  format($$select public.save_session(%L, null, %L, null, 'Seoul Rock', null, date '2030-04-10', null, null, null)$$,
    pg_temp.v('tok_c'), pg_temp.v('gym_home')),
  'a session cannot have both a gym and a place name');
select pg_temp.expect_error(
  format($$select public.save_session(%L, null, null, null, '   ', null, date '2030-04-10', null, null, null)$$, pg_temp.v('tok_c')),
  'a session needs a gym or a place name');
select pg_temp.expect_error(
  format($$select public.save_session(%L, null, null, null, %L, null, date '2030-04-10', null, null, null)$$,
    pg_temp.v('tok_c'), repeat('x', 61)),
  'a place name longer than 60 characters is rejected');
select pg_temp.expect_error(
  format($$select public.save_session(%L, null, %L, null, null, null, null, null, null, null)$$, pg_temp.v('tok_c'), pg_temp.v('gym_home')),
  'a session needs a date');
select pg_temp.expect_error(
  format($$select public.save_session(%L, null, %L, null, null, null, date '2030-04-10', null, '21:00', null)$$,
    pg_temp.v('tok_c'), pg_temp.v('gym_home')),
  'an end time without a start time is rejected');
select pg_temp.expect_error(
  format($$select public.save_session(%L, null, %L, null, null, null, date '2030-04-10', '19:00', '18:59', null)$$,
    pg_temp.v('tok_c'), pg_temp.v('gym_home')),
  'an end time before the start time is rejected');
select pg_temp.expect_error(
  format($$select public.save_session(%L, null, %L, null, null, null, date '2030-04-10', '19:00', '19:00', null)$$,
    pg_temp.v('tok_c'), pg_temp.v('gym_home')),
  'an end time equal to the start time is rejected');
select pg_temp.expect_error(
  format($$select public.save_session(%L, null, %L, null, null, null, date '2030-04-10', null, null, %L)$$,
    pg_temp.v('tok_c'), pg_temp.v('gym_home'), repeat('x', 201)),
  'a session note longer than 200 characters is rejected');
select pg_temp.check_true(
  public.save_session(
    pg_temp.v('tok_c'), pg_temp.v('s_day')::uuid, pg_temp.v('gym_home')::uuid, null, null, null,
    date '2030-04-06', null, null, repeat('x', 200)) ->> 'note' = repeat('x', 200),
  'a session note of exactly 200 characters is accepted');
select pg_temp.expect_error(
  format($$select public.save_session(%L, null, null, null, 'Seoul Rock', 'Korea', date '2030-04-10', null, null, null)$$, pg_temp.v('tok_c')),
  'an unknown time zone for a one-time place is rejected');
select pg_temp.expect_error(
  format($$select public.save_session(%L, null, %L, %L, null, null, date '2030-04-10', null, null, null)$$,
    pg_temp.v('tok_c'), pg_temp.v('gym_home'), pg_temp.v('outlet_side')),
  'a session cannot use an outlet of a different gym');
select pg_temp.expect_error(
  format($$select public.save_session(%L, null, null, %L, 'Seoul Rock', null, date '2030-04-10', null, null, null)$$,
    pg_temp.v('tok_c'), pg_temp.v('outlet_home')),
  'a one-time place cannot have an outlet');

-- Nothing crosses groups.
select pg_temp.expect_error(
  $$select public.save_session('not-a-real-token', null, null, null, 'X', null, date '2030-04-10', null, null, null)$$,
  'unknown token cannot plan a session');
select pg_temp.expect_error(
  format($$select public.save_session(%L, null, %L, null, null, null, date '2030-04-10', null, null, null)$$,
    pg_temp.v('tok_c'), pg_temp.v('gym_z')),
  'a session cannot use another group''s gym');
select pg_temp.expect_error(
  format($$select public.save_session(%L, null, %L, null, null, null, date '2030-04-10', null, null, null, %L)$$,
    pg_temp.v('tok_c'), pg_temp.v('gym_home'), pg_temp.v('kai')),
  'a session cannot be created by another group''s member');
select pg_temp.expect_error(
  format($$select public.save_session(%L, null, %L, null, null, null, date '2030-04-10', null, null, null, %L, array[%L]::uuid[])$$,
    pg_temp.v('tok_c'), pg_temp.v('gym_home'), pg_temp.v('eli'), pg_temp.v('kai')),
  'another group''s member cannot be marked going when a session is created');
select pg_temp.expect_error(
  format($$select public.save_session(%L, %L, %L, null, null, null, date '2030-04-06', '07:00', null, 'Hacked')$$,
    pg_temp.v('tok_z'), pg_temp.v('s_timed'), pg_temp.v('gym_z')),
  'cannot edit another group''s session');
select pg_temp.expect_error(
  format($$select public.delete_session(%L, %L)$$, pg_temp.v('tok_z'), pg_temp.v('s_timed')),
  'cannot delete another group''s session');
select pg_temp.expect_error(
  format($$select public.set_session_attendance(%L, %L, %L, 'going')$$, pg_temp.v('tok_z'), pg_temp.v('s_timed'), pg_temp.v('kai')),
  'cannot answer on another group''s session, even as your own member');
select pg_temp.expect_error(
  format($$select public.set_session_attendance(%L, %L, %L, 'going')$$, pg_temp.v('tok_c'), pg_temp.v('s_timed'), pg_temp.v('kai')),
  'another group''s member cannot be given an answer on this group''s session');
select pg_temp.expect_error(
  format($$select public.set_session_attendance(%L, %L, %L, null)$$, pg_temp.v('tok_z'), pg_temp.v('s_timed'), pg_temp.v('eli')),
  'another group''s link cannot clear an answer');
select pg_temp.check_true(
  (select count(*) = 1 from json_array_elements(public.get_group_data(pg_temp.v('tok_c')) -> 'sessions') s
   where s ->> 'id' = pg_temp.v('s_timed') and s ->> 'start_time' = '19:00' and s ->> 'note' = 'Dinner after')
  and (select count(*) = 1 from json_array_elements(public.get_group_data(pg_temp.v('tok_c')) -> 'session_attendees') a
       where a ->> 'session_id' = pg_temp.v('s_timed')),
  'the rejected cross-group calls changed nothing');

-- Editing.
select pg_temp.check_true(
  (select r ->> 'start_time' = '18:30' and r ->> 'end_time' is null and r ->> 'session_date' = '2030-04-05'
      and r ->> 'outlet_id' is null and r ->> 'created_by' = pg_temp.v('eli')
   from public.save_session(
     pg_temp.v('tok_c'), pg_temp.v('s_timed')::uuid, pg_temp.v('gym_home')::uuid, null, null, null,
     date '2030-04-05', '18:30', null, 'Dinner after', pg_temp.v('fay')::uuid, array[pg_temp.v('fay')]::uuid[]) r),
  'a session can be edited, and editing keeps who created it');
select pg_temp.check_true(
  (select count(*) = 1 and bool_and(a ->> 'member_id' = pg_temp.v('eli'))
   from json_array_elements(public.get_group_data(pg_temp.v('tok_c')) -> 'session_attendees') a
   where a ->> 'session_id' = pg_temp.v('s_timed')),
  'editing a session does not touch the answers, whatever going list is sent');
select pg_temp.check_true(
  (select r ->> 'gym_id' is null and r ->> 'place_name' = 'Busan Rock' and r ->> 'time_zone' = 'Asia/Seoul'
   from public.save_session(
     pg_temp.v('tok_c'), pg_temp.v('s_day')::uuid, null, null, 'Busan Rock', 'Asia/Seoul', date '2030-04-06', null, null, null) r)
  and (select r ->> 'gym_id' = pg_temp.v('gym_home') and r ->> 'place_name' is null and r ->> 'time_zone' is null
       from public.save_session(
         pg_temp.v('tok_c'), pg_temp.v('s_day')::uuid, pg_temp.v('gym_home')::uuid, null, null, null, date '2030-04-06', null, null, null) r),
  'a session with no uses logged can be moved to a one-time place and back to a gym');
select pg_temp.expect_error(
  format($$select public.save_session(%L, %L, null, null, 'X', null, date '2030-04-06', null, null, null)$$,
    pg_temp.v('tok_c'), gen_random_uuid()),
  'editing a missing session reports it');

-- 7f. Answers: going, interested, declined, or none.
select pg_temp.check_true(
  public.set_session_attendance(pg_temp.v('tok_c'), pg_temp.v('s_timed')::uuid, pg_temp.v('fay')::uuid, ' Interested ')
    ->> 'status' = 'interested',
  'a member can answer interested');
select pg_temp.check_true(
  public.set_session_attendance(pg_temp.v('tok_c'), pg_temp.v('s_timed')::uuid, pg_temp.v('fay')::uuid, 'declined') ->> 'status' = 'declined'
  and public.set_session_attendance(pg_temp.v('tok_c'), pg_temp.v('s_timed')::uuid, pg_temp.v('fay')::uuid, 'going') ->> 'status' = 'going',
  'a member can change their answer to declined and to going');
select pg_temp.check_true(
  (select count(*) = 2 and bool_and(a ->> 'status' = 'going')
   from json_array_elements(public.get_group_data(pg_temp.v('tok_c')) -> 'session_attendees') a
   where a ->> 'session_id' = pg_temp.v('s_timed')),
  'changing an answer replaces it: one row per member per session');
select pg_temp.expect_error(
  format($$select public.set_session_attendance(%L, %L, %L, 'maybe')$$, pg_temp.v('tok_c'), pg_temp.v('s_timed'), pg_temp.v('fay')),
  'an answer other than going, interested or declined is rejected');
select pg_temp.check_true(
  public.set_session_attendance(pg_temp.v('tok_c'), pg_temp.v('s_timed')::uuid, pg_temp.v('eli')::uuid, null) is null
  and public.set_session_attendance(pg_temp.v('tok_c'), pg_temp.v('s_timed')::uuid, pg_temp.v('eli')::uuid, '') is null,
  'a null or blank answer clears it, and clearing twice is harmless');
select pg_temp.check_true(
  (select count(*) = 1 and bool_and(a ->> 'member_id' = pg_temp.v('fay'))
   from json_array_elements(public.get_group_data(pg_temp.v('tok_c')) -> 'session_attendees') a
   where a ->> 'session_id' = pg_temp.v('s_timed')),
  'a cleared answer is gone and the other member''s answer stays');
select pg_temp.expect_error(
  format($$select public.set_session_attendance(%L, %L, %L, 'going')$$, pg_temp.v('tok_c'), gen_random_uuid(), pg_temp.v('fay')),
  'answering on a missing session reports it');
select pg_temp.expect_error(
  $$select public.set_session_attendance('not-a-real-token', gen_random_uuid(), gen_random_uuid(), 'going')$$,
  'unknown token cannot answer');

-- 7g. Uses linked to a session. (Every save_use call above uses an older
-- argument list with no session, which must keep working.)
insert into t select 'use_old8', public.save_use(
  pg_temp.v('tok_c'), null, pg_temp.v('gym_home')::uuid, null, pg_temp.v('eli')::uuid, pg_temp.v('eli')::uuid,
  date '2030-04-05', 1) ->> 'id';
select pg_temp.check_true(
  (select count(*) = 1 from json_array_elements(public.get_group_data(pg_temp.v('tok_c')) -> 'uses') u
   where u ->> 'id' = pg_temp.v('use_old8') and u ->> 'session_id' is null and (u::jsonb ? 'session_id')),
  'the old save_use argument lists still work and such a use has no session: session_id comes back as null');
insert into t select 'use_s', public.save_use(
  pg_temp.v('tok_c'), null, pg_temp.v('gym_home')::uuid, null, pg_temp.v('eli')::uuid, pg_temp.v('fay')::uuid,
  date '2030-04-05', 1, 'Evening', pg_temp.v('s_timed')) ->> 'id';
select pg_temp.check_true(
  (select count(*) = 1 from json_array_elements(public.get_group_data(pg_temp.v('tok_c')) -> 'uses') u
   where u ->> 'id' = pg_temp.v('use_s') and u ->> 'session_id' = pg_temp.v('s_timed') and u ->> 'note' = 'Evening'),
  'a use can be logged from a session, and get_group_data returns the link');
select pg_temp.check_true(
  public.save_use(
    pg_temp.v('tok_c'), null, pg_temp.v('gym_home')::uuid, null, pg_temp.v('eli')::uuid, pg_temp.v('eli')::uuid,
    date '2030-04-06', 1, null, pg_temp.v('s_day')) ->> 'session_id' = pg_temp.v('s_day'),
  'two sessions at the same gym keep their own uses');
select pg_temp.expect_error(
  format($$select public.save_use(%L, null, %L, null, %L, %L, date '2030-04-05', 1, null, %L)$$,
    pg_temp.v('tok_c'), pg_temp.v('gym_jp'), pg_temp.v('eli'), pg_temp.v('eli'), pg_temp.v('s_timed')),
  'a use cannot be linked to a session at a different gym');
select pg_temp.expect_error(
  format($$select public.save_use(%L, null, %L, null, %L, %L, date '2030-04-10', 1, null, %L)$$,
    pg_temp.v('tok_c'), pg_temp.v('gym_home'), pg_temp.v('eli'), pg_temp.v('eli'), pg_temp.v('s_place')),
  'a use cannot be linked to a session at a one-time place');
select pg_temp.expect_error(
  format($$select public.save_use(%L, null, %L, null, %L, %L, date '2030-04-05', 1, null, %L)$$,
    pg_temp.v('tok_z'), pg_temp.v('gym_z'), pg_temp.v('kai'), pg_temp.v('kai'), pg_temp.v('s_timed')),
  'a use cannot be linked to another group''s session');
select pg_temp.expect_error(
  format($$select public.save_use(%L, null, %L, null, %L, %L, date '2030-04-05', 1, null, 'not-an-id')$$,
    pg_temp.v('tok_c'), pg_temp.v('gym_home'), pg_temp.v('eli'), pg_temp.v('eli')),
  'a session id that is not an id is rejected');
select pg_temp.check_true(
  (select r ->> 'session_id' = pg_temp.v('s_timed') and r ->> 'pass_count' = '2'
   from public.save_use(
     pg_temp.v('tok_c'), pg_temp.v('use_s')::uuid, pg_temp.v('gym_home')::uuid, null, pg_temp.v('eli')::uuid,
     pg_temp.v('fay')::uuid, date '2030-04-05', 2) r)
  and (select r ->> 'session_id' = pg_temp.v('s_timed') and r ->> 'note' = 'Evening'
       from public.save_use(
         pg_temp.v('tok_c'), pg_temp.v('use_s')::uuid, pg_temp.v('gym_home')::uuid, null, pg_temp.v('eli')::uuid,
         pg_temp.v('fay')::uuid, date '2030-04-05', 2, 'Evening') r),
  'editing a use with either older argument list keeps its session (an old phone cannot unlink it)');
select pg_temp.expect_error(
  format($$select public.save_session(%L, %L, %L, null, null, null, date '2030-04-05', '18:30', null, null)$$,
    pg_temp.v('tok_c'), pg_temp.v('s_timed'), pg_temp.v('gym_jp')),
  'the gym of a session with uses logged cannot be changed');
select pg_temp.expect_error(
  format($$select public.save_session(%L, %L, null, null, 'Elsewhere', null, date '2030-04-05', '18:30', null, null)$$,
    pg_temp.v('tok_c'), pg_temp.v('s_timed')),
  'a session with uses logged cannot be turned into a one-time place');
select pg_temp.check_true(
  public.save_session(
    pg_temp.v('tok_c'), pg_temp.v('s_timed')::uuid, pg_temp.v('gym_home')::uuid, pg_temp.v('outlet_home')::uuid, null, null,
    date '2030-04-05', '18:45', '21:00', 'Dinner after') ->> 'start_time' = '18:45',
  'a session with uses logged can still have its time, outlet and note edited');
select pg_temp.check_true(
  public.save_use(
    pg_temp.v('tok_c'), pg_temp.v('use_s')::uuid, pg_temp.v('gym_home')::uuid, null, pg_temp.v('eli')::uuid,
    pg_temp.v('fay')::uuid, date '2030-04-05', 2, 'Evening', '') ->> 'session_id' is null
  and public.save_use(
    pg_temp.v('tok_c'), pg_temp.v('use_s')::uuid, pg_temp.v('gym_home')::uuid, null, pg_temp.v('eli')::uuid,
    pg_temp.v('fay')::uuid, date '2030-04-05', 2, 'Evening', pg_temp.v('s_timed')) ->> 'session_id' = pg_temp.v('s_timed'),
  'a blank session takes a use out of its session, and an id puts it back');
select pg_temp.check_true(
  (select r ->> 'session_id' is null and r ->> 'gym_id' = pg_temp.v('gym_jp')
   from public.save_use(
     pg_temp.v('tok_c'), pg_temp.v('use_s')::uuid, pg_temp.v('gym_jp')::uuid, null, pg_temp.v('eli')::uuid,
     pg_temp.v('fay')::uuid, date '2030-04-05', 2, 'Evening') r),
  'moving a linked use to another gym with an older argument list takes it out of the session instead of failing');
select public.save_use(
  pg_temp.v('tok_c'), pg_temp.v('use_s')::uuid, pg_temp.v('gym_home')::uuid, null, pg_temp.v('eli')::uuid,
  pg_temp.v('fay')::uuid, date '2030-04-05', 2, 'Evening', pg_temp.v('s_timed'));
select pg_temp.check_true(
  (select count(*) = 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'save_use'),
  'only one save_use exists (the old signature was dropped)');

-- Removing an outlet takes it off the session; a gym with a session stays.
select public.delete_outlet(pg_temp.v('tok_c'), pg_temp.v('outlet_home')::uuid);
select pg_temp.check_true(
  (select count(*) = 1 from json_array_elements(public.get_group_data(pg_temp.v('tok_c')) -> 'sessions') s
   where s ->> 'id' = pg_temp.v('s_timed') and s ->> 'outlet_id' is null and s ->> 'gym_id' = pg_temp.v('gym_home')),
  'deleting an outlet leaves its sessions at the gym with no outlet');
insert into t select 's_side', public.save_session(
  pg_temp.v('tok_c'), null, pg_temp.v('gym_old5')::uuid, null, null, null, date '2030-04-20', null, null, null) ->> 'id';
select pg_temp.expect_error(
  format($$select public.delete_gym(%L, %L)$$, pg_temp.v('tok_c'), pg_temp.v('gym_old5')),
  'a gym with a planned session cannot be deleted');
select public.delete_session(pg_temp.v('tok_c'), pg_temp.v('s_side')::uuid);
select public.delete_gym(pg_temp.v('tok_c'), pg_temp.v('gym_old5')::uuid);
select pg_temp.check_true(
  (select count(*) = 0 from json_array_elements(public.get_group_data(pg_temp.v('tok_c')) -> 'gyms') y
   where y ->> 'id' = pg_temp.v('gym_old5')),
  'once its session is deleted, the gym can be deleted');

-- Deleting a member removes their answers and leaves the sessions they planned.
insert into t select 'gil', public.save_member(pg_temp.v('tok_c'), null, 'Gil', true) ->> 'id';
insert into t select 's_gil', public.save_session(
  pg_temp.v('tok_c'), null, null, null, 'Gil''s wall', null, date '2030-04-21', null, null, null, pg_temp.v('gil')::uuid) ->> 'id';
select public.set_session_attendance(pg_temp.v('tok_c'), pg_temp.v('s_timed')::uuid, pg_temp.v('gil')::uuid, 'interested');
select public.delete_member(pg_temp.v('tok_c'), pg_temp.v('gil')::uuid);
select pg_temp.check_true(
  (select count(*) = 0 from json_array_elements(public.get_group_data(pg_temp.v('tok_c')) -> 'session_attendees') a
   where a ->> 'member_id' = pg_temp.v('gil'))
  and (select count(*) = 1 from json_array_elements(public.get_group_data(pg_temp.v('tok_c')) -> 'sessions') s
       where s ->> 'id' = pg_temp.v('s_gil') and s ->> 'created_by' is null),
  'deleting a member removes their answers and keeps the session they planned, with no creator');

-- Deleting a session keeps its uses, unlinked.
select public.delete_session(pg_temp.v('tok_c'), pg_temp.v('s_timed')::uuid);
select pg_temp.check_true(
  (select count(*) = 1 from json_array_elements(public.get_group_data(pg_temp.v('tok_c')) -> 'uses') u
   where u ->> 'id' = pg_temp.v('use_s') and u ->> 'session_id' is null and u ->> 'pass_count' = '2')
  and (select count(*) = 1 from json_array_elements(public.get_group_data(pg_temp.v('tok_c')) -> 'uses') u
       where u ->> 'session_id' = pg_temp.v('s_day')),
  'deleting a session keeps the uses logged from it, unlinked, and leaves other sessions'' uses alone');
select pg_temp.check_true(
  (select count(*) = 0 from json_array_elements(public.get_group_data(pg_temp.v('tok_c')) -> 'sessions') s
   where s ->> 'id' = pg_temp.v('s_timed'))
  and (select count(*) = 0 from json_array_elements(public.get_group_data(pg_temp.v('tok_c')) -> 'session_attendees') a
       where a ->> 'session_id' = pg_temp.v('s_timed')),
  'a deleted session and its answers are gone');
select pg_temp.expect_error(
  format($$select public.delete_session(%L, %L)$$, pg_temp.v('tok_c'), pg_temp.v('s_timed')),
  'deleting a missing session reports it');
select pg_temp.expect_error(
  $$select app_private.time_zone_name('Asia/Tokyo')$$, 'anon cannot call the private time zone helper');
select pg_temp.expect_error(
  $$select app_private.session_json(null)$$, 'anon cannot call the private session helper');

-- 7h. Calendar feeds. Group F: Hal, Ivy and Jon, Feed Wall (outlet East) and
-- Tokyo Feed Wall (in Tokyo time). Group G has its own Hal and one session.
insert into t select 'tok_f',
  public.create_group('Feed group F', array['Hal', 'Ivy', 'Jon'], 'SGD', 'Asia/Singapore') ->> 'share_token';
insert into t select 'tok_g', public.create_group('Feed group G', array['Hal']) ->> 'share_token';
insert into t
select lower(m ->> 'name'), m ->> 'id' from json_array_elements(public.get_group_data(pg_temp.v('tok_f')) -> 'members') m;
insert into t
select 'hal_g', m ->> 'id' from json_array_elements(public.get_group_data(pg_temp.v('tok_g')) -> 'members') m;
insert into t select 'gym_f', public.save_gym(pg_temp.v('tok_f'), null, 'Feed Wall', null) ->> 'id';
insert into t select 'outlet_f', public.save_outlet(pg_temp.v('tok_f'), null, pg_temp.v('gym_f')::uuid, 'East') ->> 'id';
insert into t select 'gym_f_tokyo',
  public.save_gym(pg_temp.v('tok_f'), null, 'Tokyo Feed Wall', null, null, null, 'Asia/Tokyo') ->> 'id';

-- Hal plans a timed session (Going); Ivy is interested, Jon cannot go.
insert into t select 'f_timed', public.save_session(
  pg_temp.v('tok_f'), null, pg_temp.v('gym_f')::uuid, pg_temp.v('outlet_f')::uuid, null, null,
  date '2030-05-04', '19:00', '21:00', 'Bring chalk', pg_temp.v('hal')::uuid) ->> 'id';
select public.set_session_attendance(pg_temp.v('tok_f'), pg_temp.v('f_timed')::uuid, pg_temp.v('ivy')::uuid, 'interested');
select public.set_session_attendance(pg_temp.v('tok_f'), pg_temp.v('f_timed')::uuid, pg_temp.v('jon')::uuid, 'declined');
-- Ivy plans a day-only trip to a one-time place in Paris time; Hal is interested.
insert into t select 'f_day', public.save_session(
  pg_temp.v('tok_f'), null, null, null, 'Crag trip', 'Europe/Paris',
  date '2030-05-05', null, null, null, pg_temp.v('ivy')::uuid) ->> 'id';
select public.set_session_attendance(pg_temp.v('tok_f'), pg_temp.v('f_day')::uuid, pg_temp.v('hal')::uuid, 'interested');
-- Hal plans a session in Tokyo with no end time.
insert into t select 'f_tokyo', public.save_session(
  pg_temp.v('tok_f'), null, pg_temp.v('gym_f_tokyo')::uuid, null, null, null,
  date '2030-05-06', '10:00', null, null, pg_temp.v('hal')::uuid) ->> 'id';
-- Ivy plans two more: Hal cannot go to one and has not answered the other.
insert into t select 'f_declined', public.save_session(
  pg_temp.v('tok_f'), null, pg_temp.v('gym_f')::uuid, null, null, null,
  date '2030-05-07', '18:00', null, null, pg_temp.v('ivy')::uuid) ->> 'id';
select public.set_session_attendance(pg_temp.v('tok_f'), pg_temp.v('f_declined')::uuid, pg_temp.v('hal')::uuid, 'declined');
insert into t select 'f_unanswered', public.save_session(
  pg_temp.v('tok_f'), null, pg_temp.v('gym_f')::uuid, null, null, null,
  date '2030-05-08', null, null, null, pg_temp.v('ivy')::uuid) ->> 'id';
-- The other group's Hal has a session of their own.
insert into t select 'g_session', public.save_session(
  pg_temp.v('tok_g'), null, null, null, 'Other group wall', null,
  date '2030-05-04', '08:00', null, null, pg_temp.v('hal_g')::uuid) ->> 'id';

-- Keys.
insert into t select 'key_hal',
  public.get_calendar_feed_key(pg_temp.v('tok_f'), pg_temp.v('hal')::uuid) ->> 'feed_key';
select pg_temp.check_true(length(pg_temp.v('key_hal')) = 64, 'a feed key is 64 characters');
select pg_temp.check_true(
  public.get_calendar_feed_key(pg_temp.v('tok_f'), pg_temp.v('hal')::uuid) ->> 'feed_key' = pg_temp.v('key_hal')
  and public.get_calendar_feed_key(pg_temp.v('tok_f'), pg_temp.v('hal')::uuid) ->> 'member_id' = pg_temp.v('hal'),
  'asking for a feed key again returns the same key');
insert into t select 'key_ivy',
  public.get_calendar_feed_key(pg_temp.v('tok_f'), pg_temp.v('ivy')::uuid) ->> 'feed_key';
insert into t select 'key_hal_g',
  public.get_calendar_feed_key(pg_temp.v('tok_g'), pg_temp.v('hal_g')::uuid) ->> 'feed_key';
select pg_temp.check_true(
  (select count(distinct x) = 5
   from unnest(array[pg_temp.v('key_hal'), pg_temp.v('key_ivy'), pg_temp.v('key_hal_g'),
                     pg_temp.v('tok_f'), pg_temp.v('tok_g')]) x),
  'each member has their own feed key, and none is a share token');
select pg_temp.expect_error(
  format($$select public.get_calendar_feed_key('wrong-token', %L)$$, pg_temp.v('hal')),
  'a feed key needs the group link');
select pg_temp.expect_error(
  format($$select public.get_calendar_feed_key(%L, %L)$$, pg_temp.v('tok_g'), pg_temp.v('hal')),
  'a feed key cannot be had for a member of another group');
select pg_temp.expect_error(
  format($$select public.reset_calendar_feed_key(%L, %L)$$, pg_temp.v('tok_g'), pg_temp.v('hal')),
  'a feed key cannot be reset for a member of another group');
select pg_temp.expect_error(
  format($$select public.get_calendar_feed_key(%L, %L)$$, pg_temp.v('tok_f'), gen_random_uuid()),
  'a feed key for a missing member reports it');

-- A feed key opens the feed and nothing else; a share token opens no feed.
select pg_temp.expect_error(
  format($$select public.get_group_data(%L)$$, pg_temp.v('key_hal')), 'a feed key is not a group link: no data');
select pg_temp.expect_error(
  format($$select public.save_member(%L, null, 'Intruder', true)$$, pg_temp.v('key_hal')),
  'a feed key is not a group link: no writes');
select pg_temp.expect_error(
  format($$select public.get_calendar_feed_key(%L, %L)$$, pg_temp.v('key_hal'), pg_temp.v('hal')),
  'a feed key cannot be used to ask for a feed key');
select pg_temp.expect_error(
  format($$select public.reset_calendar_feed_key(%L, %L)$$, pg_temp.v('key_hal'), pg_temp.v('hal')),
  'a feed key cannot be used to reset a feed key');
select pg_temp.check_true(
  public.get_calendar_feed(pg_temp.v('tok_f')) is null, 'a share token is not a feed key: no feed');
select pg_temp.check_true(
  public.get_calendar_feed('no-such-key-no-such-key-no-such-key-no-such-key') is null
  and public.get_calendar_feed('') is null and public.get_calendar_feed(null) is null
  and public.get_calendar_feed(repeat('0', 64)) is null,
  'an unknown, blank or missing feed key returns nothing, with no error');
select pg_temp.check_true(
  position(pg_temp.v('key_hal') in public.get_group_data(pg_temp.v('tok_f'))::text) = 0
  and position('feed_key' in public.get_group_data(pg_temp.v('tok_f'))::text) = 0,
  'get_group_data does not return feed keys');
select pg_temp.check_true(
  position('feed_key' in public.save_member(pg_temp.v('tok_f'), pg_temp.v('jon')::uuid, 'Jon', true)::text) = 0,
  'save_member does not return a feed key');
select pg_temp.expect_error(
  'select calendar_feed_key from public.members', 'anon cannot read the feed key column');
select pg_temp.expect_error($$select app_private.new_feed_key()$$, 'anon cannot call the private feed key helper');

-- What a feed holds.
select pg_temp.check_true(
  (select f -> 'group' ->> 'name' = 'Feed group F' and f -> 'group' ->> 'time_zone' = 'Asia/Singapore'
     and f -> 'member' ->> 'name' = 'Hal'
   from public.get_calendar_feed(pg_temp.v('key_hal')) f),
  'a feed names its group, the group''s time zone and its member');
select pg_temp.check_true(
  (select json_agg(s ->> 'id')::text = json_build_array(pg_temp.v('f_timed'), pg_temp.v('f_day'), pg_temp.v('f_tokyo'))::text
   from json_array_elements(public.get_calendar_feed(pg_temp.v('key_hal')) -> 'sessions') s),
  'a feed holds exactly the sessions its member is Going or Interested for, in date order');
select pg_temp.check_true(
  (select count(*) = 0 from json_array_elements(public.get_calendar_feed(pg_temp.v('key_hal')) -> 'sessions') s
   where s ->> 'id' in (pg_temp.v('f_declined'), pg_temp.v('f_unanswered'), pg_temp.v('g_session'))),
  'a declined session, an unanswered one and another group''s are not in the feed');
select pg_temp.check_true(
  (select s ->> 'gym_name' = 'Feed Wall' and s ->> 'outlet_name' = 'East' and s ->> 'place_name' is null
     and s ->> 'time_zone' = 'Asia/Singapore' and s ->> 'session_date' = '2030-05-04'
     and s ->> 'start_time' = '19:00' and s ->> 'end_time' = '21:00' and s ->> 'note' = 'Bring chalk'
     and s ->> 'status' = 'going' and (s -> 'going')::text = '["Hal"]' and (s -> 'interested')::text = '["Ivy"]'
   from json_array_elements(public.get_calendar_feed(pg_temp.v('key_hal')) -> 'sessions') s
   where s ->> 'id' = pg_temp.v('f_timed')),
  'a gym session carries its gym, outlet, the group''s zone, times as HH:MM, note, answer and who is coming');
select pg_temp.check_true(
  (select s ->> 'gym_name' is null and s ->> 'outlet_name' is null and s ->> 'place_name' = 'Crag trip'
     and s ->> 'time_zone' = 'Europe/Paris' and s ->> 'start_time' is null and s ->> 'end_time' is null
     and s ->> 'status' = 'interested' and (s -> 'going')::text = '["Ivy"]' and (s -> 'interested')::text = '["Hal"]'
   from json_array_elements(public.get_calendar_feed(pg_temp.v('key_hal')) -> 'sessions') s
   where s ->> 'id' = pg_temp.v('f_day')),
  'a day-only session at a one-time place carries the place''s own zone, no times, and the Interested answer');
select pg_temp.check_true(
  (select s ->> 'gym_name' = 'Tokyo Feed Wall' and s ->> 'time_zone' = 'Asia/Tokyo'
     and s ->> 'start_time' = '10:00' and s ->> 'end_time' is null and (s -> 'interested')::text = '[]'
   from json_array_elements(public.get_calendar_feed(pg_temp.v('key_hal')) -> 'sessions') s
   where s ->> 'id' = pg_temp.v('f_tokyo')),
  'a session at a gym with its own zone carries the gym''s zone');
select pg_temp.check_true(
  (select bool_and(array(select json_object_keys(s)) = array['id', 'gym_name', 'outlet_name', 'place_name',
     'time_zone', 'session_date', 'start_time', 'end_time', 'note', 'status', 'going', 'interested'])
   from json_array_elements(public.get_calendar_feed(pg_temp.v('key_hal')) -> 'sessions') s)
  and array(select json_object_keys(public.get_calendar_feed(pg_temp.v('key_hal')))) = array['group', 'member', 'sessions'],
  'a feed carries those fields and no others');
select pg_temp.check_true(
  (select bool_and(position(x in public.get_calendar_feed(pg_temp.v('key_hal'))::text) = 0)
   from unnest(array[pg_temp.v('tok_f'), pg_temp.v('key_hal'), pg_temp.v('key_ivy'), pg_temp.v('hal'),
                     pg_temp.v('ivy'), pg_temp.v('jon'), pg_temp.v('gym_f'), pg_temp.v('outlet_f')]) x),
  'a feed holds no share token, no feed key and no member, gym or outlet id');
select pg_temp.check_true(
  (select json_agg(s ->> 'id')::text
     = json_build_array(pg_temp.v('f_timed'), pg_temp.v('f_day'), pg_temp.v('f_declined'), pg_temp.v('f_unanswered'))::text
   from json_array_elements(public.get_calendar_feed(pg_temp.v('key_ivy')) -> 'sessions') s)
  and (select s ->> 'status' = 'interested'
       from json_array_elements(public.get_calendar_feed(pg_temp.v('key_ivy')) -> 'sessions') s
       where s ->> 'id' = pg_temp.v('f_timed')),
  'another member''s feed holds their own sessions and their own answers');
select pg_temp.check_true(
  (select json_agg(s ->> 'id')::text = json_build_array(pg_temp.v('g_session'))::text
   from json_array_elements(public.get_calendar_feed(pg_temp.v('key_hal_g')) -> 'sessions') s)
  and public.get_calendar_feed(pg_temp.v('key_hal_g')) -> 'group' ->> 'name' = 'Feed group G',
  'a member of another group with the same name gets only their own group''s sessions');

-- The feed follows the answers.
select public.set_session_attendance(pg_temp.v('tok_f'), pg_temp.v('f_tokyo')::uuid, pg_temp.v('hal')::uuid, 'declined');
select public.set_session_attendance(pg_temp.v('tok_f'), pg_temp.v('f_day')::uuid, pg_temp.v('hal')::uuid, null);
select public.set_session_attendance(pg_temp.v('tok_f'), pg_temp.v('f_unanswered')::uuid, pg_temp.v('hal')::uuid, 'going');
select pg_temp.check_true(
  (select json_agg(s ->> 'id')::text = json_build_array(pg_temp.v('f_timed'), pg_temp.v('f_unanswered'))::text
   from json_array_elements(public.get_calendar_feed(pg_temp.v('key_hal')) -> 'sessions') s),
  'changing an answer to Can''t go or taking it back removes the session from the feed; Going adds it');
select public.delete_session(pg_temp.v('tok_f'), pg_temp.v('f_unanswered')::uuid);
select pg_temp.check_true(
  (select json_agg(s ->> 'id')::text = json_build_array(pg_temp.v('f_timed'))::text
   from json_array_elements(public.get_calendar_feed(pg_temp.v('key_hal')) -> 'sessions') s),
  'a cancelled session leaves the feed');

-- Resetting.
insert into t select 'key_hal_2',
  public.reset_calendar_feed_key(pg_temp.v('tok_f'), pg_temp.v('hal')::uuid) ->> 'feed_key';
select pg_temp.check_true(
  length(pg_temp.v('key_hal_2')) = 64 and pg_temp.v('key_hal_2') <> pg_temp.v('key_hal'),
  'resetting gives a new feed key');
select pg_temp.check_true(
  public.get_calendar_feed(pg_temp.v('key_hal')) is null, 'the old feed key stops working after a reset');
select pg_temp.check_true(
  public.get_calendar_feed(pg_temp.v('key_hal_2')) -> 'member' ->> 'name' = 'Hal'
  and public.get_calendar_feed_key(pg_temp.v('tok_f'), pg_temp.v('hal')::uuid) ->> 'feed_key' = pg_temp.v('key_hal_2'),
  'the new feed key works and is the one handed out from now on');
select pg_temp.check_true(
  public.get_calendar_feed(pg_temp.v('key_ivy')) -> 'member' ->> 'name' = 'Ivy',
  'resetting one member''s key leaves the others'' alone');

-- A deactivated member's feed is switched off, and comes back with them.
select public.save_member(pg_temp.v('tok_f'), pg_temp.v('hal')::uuid, 'Hal', false);
select pg_temp.check_true(
  public.get_calendar_feed(pg_temp.v('key_hal_2')) is null, 'a deactivated member''s feed returns nothing');
select public.save_member(pg_temp.v('tok_f'), pg_temp.v('hal')::uuid, 'Hal', true);
select pg_temp.check_true(
  (select json_array_length(public.get_calendar_feed(pg_temp.v('key_hal_2')) -> 'sessions') = 1),
  'a reactivated member''s feed works again with the same key');
select public.delete_member(pg_temp.v('tok_f'), pg_temp.v('jon')::uuid);
select public.delete_member(pg_temp.v('tok_g'), pg_temp.v('hal_g')::uuid);
select pg_temp.check_true(
  public.get_calendar_feed(pg_temp.v('key_hal_g')) is null, 'a deleted member''s feed key is gone with them');

reset role;

select pg_temp.check_true(
  (select not bool_or(has_column_privilege(r.name, 'public.members', 'calendar_feed_key', 'select, update'))
   from (values ('anon'), ('authenticated')) r (name)),
  'neither API role can read or write the feed key column');
select pg_temp.expect_error(
  format($$update public.members set calendar_feed_key = %L where id = %L$$, pg_temp.v('key_ivy'), pg_temp.v('hal')),
  'two members cannot share a feed key');

-- The currency columns only accept three uppercase letters, whatever writes them.
select pg_temp.expect_error($$update public.groups set currency = 'sgd'$$, 'groups.currency must be three uppercase letters');
select pg_temp.expect_error($$update public.gyms set currency = 'RM'$$, 'gyms.currency must be three uppercase letters');
select pg_temp.expect_error($$update public.repayments set currency = 'YEN1'$$, 'repayments.currency must be three uppercase letters');

-- The session rules hold in the tables themselves, whatever writes them.
select pg_temp.expect_error(
  format($$update public.sessions set place_name = 'Both' where id = %L$$, pg_temp.v('s_day')),
  'sessions: a gym and a place name together are refused by the table');
select pg_temp.expect_error(
  format($$update public.sessions set time_zone = 'Asia/Tokyo' where id = %L$$, pg_temp.v('s_day')),
  'sessions: a time zone on a gym session is refused by the table');
select pg_temp.expect_error(
  format($$update public.sessions set end_time = '10:00' where id = %L$$, pg_temp.v('s_day')),
  'sessions: an end time with no start time is refused by the table');
select pg_temp.expect_error(
  format($$update public.sessions set outlet_id = gen_random_uuid() where id = %L$$, pg_temp.v('s_place')),
  'sessions: an outlet on a one-time place is refused by the table');
select pg_temp.expect_error(
  format($$update public.uses set session_id = %L where id = %L$$, pg_temp.v('s_place'), pg_temp.v('use_old8')),
  'uses.session_id cannot point at a one-time place');
select pg_temp.expect_error(
  format($$update public.uses set session_id = (select s.id from public.sessions s where s.gym_id = %L limit 1)
           where id = %L$$, pg_temp.v('gym_jp'), pg_temp.v('use_old8')),
  'uses.session_id cannot point at a session at another gym');
select pg_temp.expect_error(
  format($$insert into public.uses (group_id, gym_id, owner_id, used_by_id, used_on, pass_count, session_id)
           select y.group_id, y.id, %L, %L, date '2030-04-06', 1, %L from public.gyms y where y.id = %L$$,
    pg_temp.v('kai'), pg_temp.v('kai'), pg_temp.v('s_day'), pg_temp.v('gym_z')),
  'uses.session_id cannot point at another group''s session');
select pg_temp.expect_error(
  format($$insert into public.session_attendees (session_id, member_id, group_id, status)
           select %L, m.id, m.group_id, 'going' from public.members m where m.id = %L$$,
    pg_temp.v('s_day'), pg_temp.v('kai')),
  'session_attendees cannot join another group''s member to a session');
select pg_temp.expect_error(
  format($$insert into public.session_attendees (session_id, member_id, group_id, status)
           select s.id, %L, s.group_id, 'maybe' from public.sessions s where s.id = %L$$,
    pg_temp.v('eli'), pg_temp.v('s_place')),
  'session_attendees.status must be going, interested or declined');

-- 8. Structure: RLS on with no policies, definer functions with a fixed search_path.
select pg_temp.check_true(
  (select count(*) = 9 and bool_and(c.relrowsecurity)
   from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
     and c.relname in ('groups', 'members', 'gyms', 'outlets', 'purchases', 'uses', 'repayments',
                       'sessions', 'session_attendees')),
  'row level security is enabled on all nine tables');
select pg_temp.check_true(
  (select count(*) = 9 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'),
  'those nine are the only tables');
select pg_temp.check_true(
  (select not bool_or(has_table_privilege(r.name, c.oid, 'select, insert, update, delete'))
   from pg_class c cross join (values ('anon'), ('authenticated')) r (name)
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'),
  'neither API role has any privilege on any table');
select pg_temp.check_true(
  (select count(*) = 0 from pg_policies where schemaname = 'public'), 'no policies exist');
select pg_temp.check_true(
  (select count(*) = 22 and bool_and(p.prosecdef) and bool_and(p.proconfig @> array['search_path=""'])
     and bool_and(has_function_privilege('anon', p.oid, 'execute'))
     and not bool_or(has_function_privilege('public', p.oid, 'execute'))
   from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and (p.proname in ('create_group', 'get_group_data', 'set_group_currency', 'set_group_time_zone',
                        'set_session_attendance', 'get_calendar_feed_key', 'reset_calendar_feed_key',
                        'get_calendar_feed')
          or p.proname ~ '^(save|delete)_')),
  'all 22 API functions are SECURITY DEFINER with an empty search_path, executable by anon and not by PUBLIC');
select pg_temp.check_true(
  (select count(*) = 23 from pg_proc p where p.pronamespace = 'public'::regnamespace),
  'the 22 API functions and keep_alive are the only public functions');

-- 9. The keep-alive function: callable by the anonymous role, reveals nothing.
select pg_temp.check_true(
  (select count(*) = 1 and bool_and(p.prosecdef) and bool_and(p.proconfig @> array['search_path=""'])
     and bool_and(has_function_privilege('anon', p.oid, 'execute'))
   from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.proname = 'keep_alive'),
  'keep_alive is SECURITY DEFINER with an empty search_path and executable by anon');
set local role anon;
select pg_temp.check_true((select public.keep_alive() is not null), 'anon can call keep_alive and gets a timestamp');
reset role;

rollback;
\o

\echo ALL SQL CHECKS PASSED
