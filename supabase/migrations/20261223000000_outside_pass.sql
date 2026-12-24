-- A use on a pass from outside the group.
--
-- A member sometimes climbs on a pass the group does not track: a day pass, a
-- gym membership, a friend's pass. Logging that visit keeps Plan and "Last
-- climbed" complete, but it must not take a pass from anyone's balance or
-- make anyone owe anything.
--
-- Such a use has no pass owner: owner_id is empty. save_use already passes
-- p_owner_id straight through, so its argument list and body are unchanged
-- and the previous version of the app keeps working (it never sends an empty
-- owner). An empty owner is never checked against members, like an empty
-- climber.
--
-- A use still has to involve the group: it cannot have both no owner and no
-- climber.

alter table public.uses alter column owner_id drop not null;

alter table public.uses
  add constraint uses_involves_a_member check (owner_id is not null or used_by_id is not null);

comment on column public.uses.owner_id is 'Whose passes were used; empty = a pass from outside the group (a visit only)';
