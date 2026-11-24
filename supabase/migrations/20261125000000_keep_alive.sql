-- A harmless function for the scheduled keep-alive (.github/workflows/keep-alive.yml).
--
-- Supabase pauses free-plan projects that see too little database activity.
-- Calling this through the API runs a real query against a table, returns
-- nothing about any group, and changes nothing.
create function public.keep_alive()
returns timestamptz
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform 1 from public.groups limit 1;
  return now();
end;
$$;

revoke all on function public.keep_alive() from public;
grant execute on function public.keep_alive() to anon, authenticated;
