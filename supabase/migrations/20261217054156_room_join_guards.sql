-- Make the lobby rules hold under concurrent requests.
-- The API checks capacity and status before inserting, but two joins (or a join and a start)
-- arriving together can both pass those checks. Both writes now lock the room row first.

-- 1) A join locks its room, then checks status and capacity, so joins are serialized per room.
create or replace function private.guard_room_join()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status text;
begin
  select status into v_status from public.rooms where id = new.room_id for update;
  if v_status is distinct from 'lobby' then
    raise exception 'room_started' using errcode = 'P0001';
  end if;
  if (select count(*) from public.room_players where room_id = new.room_id) >= 4 then
    raise exception 'room_full' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_room_join() from public, anon, authenticated;

create trigger room_players_guard_join
  before insert on public.room_players
  for each row execute function private.guard_room_join();

-- 2) Committing a game state also locks the room row (its UPDATE), then refuses a state whose
--    seats differ from the room's members. This catches a join that landed between a start
--    reading the member list and committing the new game.
create or replace function public.commit_game(
  p_room uuid,
  p_expected_version integer,
  p_status text,
  p_state jsonb,
  p_hands jsonb
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_version integer;
  v_user text;
begin
  update public.rooms
     set state = p_state,
         status = p_status,
         version = version + 1,
         updated_at = now()
   where id = p_room and version = p_expected_version
  returning version into v_version;

  if v_version is null then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.room_players rp
    where rp.room_id = p_room
      and not exists (
        select 1 from jsonb_array_elements(p_state -> 'players') p
        where p ->> 'id' = rp.user_id::text
      )
  ) then
    raise exception 'players_changed' using errcode = 'P0001';
  end if;

  if p_hands is not null then
    for v_user in select jsonb_object_keys(p_hands) loop
      insert into public.room_hands (room_id, user_id, resources)
      values (p_room, v_user::uuid, p_hands -> v_user)
      on conflict (room_id, user_id) do update
        set resources = excluded.resources
        where public.room_hands.resources is distinct from excluded.resources;
    end loop;
  end if;

  return v_version;
end;
$$;
revoke all on function public.commit_game(uuid, integer, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.commit_game(uuid, integer, text, jsonb, jsonb) to service_role;
