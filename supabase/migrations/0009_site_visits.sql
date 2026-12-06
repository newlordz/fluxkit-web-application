create table if not exists site_visits (
  visit_id    uuid primary key,
  created_at  timestamptz not null default now()
);

create index if not exists site_visits_created_at_idx
  on site_visits (created_at desc);

-- Seed with visits that already produced funnel events so the first charts are not empty.
insert into site_visits (visit_id, created_at)
select visit_id, min(created_at)
  from funnel_events
 group by visit_id
on conflict (visit_id) do nothing;

alter table site_visits enable row level security;
revoke all on table site_visits from anon, authenticated;
