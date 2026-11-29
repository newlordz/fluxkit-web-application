begin;

-- New email sign-ups must prove they own the inbox before any billed cloud
-- processing is attributed to them. The column is the entitlement: null means
-- unverified, and only a code delivered to that address can set it.
alter table users add column if not exists email_verified_at timestamptz;

-- Accounts that existed before this check shipped are grandfathered so the
-- rollout cannot lock anyone out of a tool they already used.
update users set email_verified_at = created_at where email_verified_at is null;

create table if not exists email_verifications (
  id uuid primary key default gen_random_uuid(),
  user_id text not null references users (id) on delete cascade,
  email citext not null,
  code_salt text not null,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts int not null default 0,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists email_verifications_user_idx on email_verifications (user_id, created_at desc);

alter table email_verifications enable row level security;

revoke all privileges on table public.email_verifications from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all privileges on table public.email_verifications from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all privileges on table public.email_verifications from authenticated;
  end if;
end;
$$;

commit;
