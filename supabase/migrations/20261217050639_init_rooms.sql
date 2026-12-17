-- DUGONGDU rooms: public game state, private hands, presence.
-- All writes go through the server (secret key / service_role). Clients only read.

create schema if not exists private;

create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[0-9a-f]{6}$'),
  host_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'lobby' check (status in ('lobby', 'playing', 'finished')),
  version integer not null default 0,
  state jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.room_players (
  room_id uuid not null references public.rooms (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  nickname text not null check (char_length(nickname) between 1 and 12),
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id),
  unique (room_id, nickname)
);
create index room_players_user_id_idx on public.room_players (user_id);

create table public.room_hands (
  room_id uuid not null,
  user_id uuid not null,
  resources jsonb not null,
  primary key (room_id, user_id),
  foreign key (room_id, user_id) references public.room_players (room_id, user_id) on delete cascade
);
create index room_hands_user_id_idx on public.room_hands (user_id);

-- Heartbeats live outside the realtime publication and are never readable by clients.
create table private.room_presence (
  room_id uuid not null references public.rooms (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  last_seen timestamptz not null default now(),
  primary key (room_id, user_id)
);

-- Membership check used by RLS. Lives in a non-exposed schema; reads only the caller's own membership.
create or replace function private.is_room_member(p_room uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.room_players
    where room_id = p_room and user_id = (select auth.uid())
  );
$$;
revoke all on function private.is_room_member(uuid) from public;
grant usage on schema private to authenticated;
grant execute on function private.is_room_member(uuid) to authenticated;

alter table public.rooms enable row level security;
alter table public.room_players enable row level security;
alter table public.room_hands enable row level security;
alter table private.room_presence enable row level security;

create policy "members read their room" on public.rooms
  for select to authenticated
  using ((select private.is_room_member(id)));

create policy "members read room players" on public.room_players
  for select to authenticated
  using ((select private.is_room_member(room_id)));

create policy "players read only their own hand" on public.room_hands
  for select to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.rooms, public.room_players, public.room_hands from anon, authenticated;
grant select on public.rooms, public.room_players, public.room_hands to authenticated;
revoke all on private.room_presence from anon, authenticated;

-- Atomic, version-checked commit of a game state and every hand. Server only.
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

grant usage on schema private to service_role;
grant all on private.room_presence to service_role;

alter publication supabase_realtime add table public.rooms, public.room_players, public.room_hands;
