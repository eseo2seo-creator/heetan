-- Computer players fill empty seats when fewer than four people gather.
-- Each bot is a real auth user from a small shared pool, so it sits in room_players and keeps its
-- hand in room_hands like anyone else: the hand stays hidden (only its owner may read it, and a bot
-- never signs in), and commit_game's seat check needs no change.

alter table public.room_players
  add column is_bot boolean not null default false;

-- One auth user per bot slot, created by the server on first use and reused across rooms.
-- A room holds at most three bots (the host is always a person), so three slots are enough.
create table public.bot_accounts (
  slot smallint primary key check (slot between 1 and 3),
  user_id uuid not null unique references auth.users (id) on delete cascade
);

alter table public.bot_accounts enable row level security;
revoke all on public.bot_accounts from anon, authenticated;
grant all on public.bot_accounts to service_role;
