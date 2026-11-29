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

reset role;

-- The currency columns only accept three uppercase letters, whatever writes them.
select pg_temp.expect_error($$update public.groups set currency = 'sgd'$$, 'groups.currency must be three uppercase letters');
select pg_temp.expect_error($$update public.gyms set currency = 'RM'$$, 'gyms.currency must be three uppercase letters');
select pg_temp.expect_error($$update public.repayments set currency = 'YEN1'$$, 'repayments.currency must be three uppercase letters');

-- 8. Structure: RLS on with no policies, definer functions with a fixed search_path.
select pg_temp.check_true(
  (select count(*) = 7 and bool_and(c.relrowsecurity)
   from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
     and c.relname in ('groups', 'members', 'gyms', 'outlets', 'purchases', 'uses', 'repayments')),
  'row level security is enabled on all seven tables');
select pg_temp.check_true(
  (select count(*) = 0 from pg_policies where schemaname = 'public'), 'no policies exist');
select pg_temp.check_true(
  (select count(*) = 15 and bool_and(p.prosecdef) and bool_and(p.proconfig @> array['search_path=""'])
     and bool_and(has_function_privilege('anon', p.oid, 'execute'))
     and not bool_or(has_function_privilege('public', p.oid, 'execute'))
   from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and (p.proname in ('create_group', 'get_group_data', 'set_group_currency') or p.proname ~ '^(save|delete)_')),
  'all 15 API functions are SECURITY DEFINER with an empty search_path, executable by anon and not by PUBLIC');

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
