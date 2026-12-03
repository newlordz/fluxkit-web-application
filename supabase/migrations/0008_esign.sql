begin;

-- Remote e-signature requests. The owner's office copy lives in pdf_bytes; each
-- signer gets an unguessable link whose SHA-256 hash is stored, never the token.
create table if not exists esign_requests (
  id            text primary key,
  owner_id      text not null references users (id) on delete cascade,
  document_name text not null,
  pdf_bytes     bytea not null,
  pages         jsonb not null,
  placements    jsonb not null,
  original_hash text not null,
  status        text not null default 'awaiting' check (status in ('awaiting', 'finalizing', 'completed', 'cancelled')),
  signed_pdf    bytea,
  final_hash    text,
  audit_events  jsonb,
  signer_count  integer not null default 0,
  created_at    timestamptz not null default now(),
  completed_at  timestamptz,
  expires_at    timestamptz not null
);
create index if not exists esign_requests_owner_idx on esign_requests (owner_id, created_at desc);

create table if not exists esign_signers (
  id          text primary key,
  request_id  text not null references esign_requests (id) on delete cascade,
  position    integer not null,
  name        text not null,
  email       citext not null,
  token_hash  text not null unique,
  status      text not null default 'awaiting' check (status in ('awaiting', 'viewed', 'signed')),
  viewed_at   timestamptz,
  signed_at   timestamptz,
  submission  jsonb
);
create index if not exists esign_signers_request_idx on esign_signers (request_id, position);

alter table esign_requests enable row level security;
alter table esign_signers enable row level security;

do $$
begin
  revoke all privileges on table esign_requests, esign_signers from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all privileges on table esign_requests, esign_signers from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all privileges on table esign_requests, esign_signers from authenticated;
  end if;
end;
$$;

commit;
