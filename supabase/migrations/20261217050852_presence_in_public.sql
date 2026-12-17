-- The private schema is not exposed to the Data API, so the server cannot reach a table there.
-- Keep presence in public, with RLS on and no client grants or policies: only service_role can use it.
drop table private.room_presence;

create table public.room_presence (
  room_id uuid not null references public.rooms (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  last_seen timestamptz not null default now(),
  primary key (room_id, user_id)
);
create index room_presence_user_id_idx on public.room_presence (user_id);

alter table public.room_presence enable row level security;
revoke all on public.room_presence from anon, authenticated;
grant all on public.room_presence to service_role;
grant all on public.rooms, public.room_players, public.room_hands to service_role;
