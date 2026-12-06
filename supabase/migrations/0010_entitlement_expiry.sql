-- Paid periods are recorded per user. A missing unlock_expires_at key keeps an
-- older or admin-granted unlock permanent, so existing accounts are not revoked.
alter table users add column if not exists unlock_expires_at jsonb not null default '{}'::jsonb;
alter table users add column if not exists pro_expires_at timestamptz;
