begin;

-- Sessions are now a 7-day idle window that slides forward on use. Clamp any
-- live session that still carries the old 30-day expiry so the new idle limit
-- applies immediately.
update sessions
   set expires_at = now() + interval '7 days'
 where revoked_at is null and expires_at > now() + interval '7 days';

-- One row per (account, device digest). Only a one-way hash of the device is
-- stored; the human-readable label and masked address exist so the owner can
-- recognise a device in the replacement chooser.
create table if not exists login_devices (
  id uuid not null default gen_random_uuid(),
  user_id text not null references users (id) on delete cascade,
  device_hash text not null,
  device_label text,
  masked_ip text,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary key (user_id, device_hash)
);
create unique index if not exists login_devices_id_idx on login_devices (id);
create index if not exists login_devices_user_seen_idx on login_devices (user_id, last_seen_at desc);
alter table login_devices enable row level security;

revoke all privileges on login_devices from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all privileges on login_devices from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all privileges on login_devices from authenticated;
  end if;
end;
$$;

-- A session remembers which device its token belongs to, so removing a device
-- can end exactly that machine's sessions without touching the others.
alter table sessions add column if not exists device_hash text;
create index if not exists sessions_device_idx
  on sessions (user_id, device_hash)
  where revoked_at is null;

commit;
