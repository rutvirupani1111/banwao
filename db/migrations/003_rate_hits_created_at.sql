-- Lets the daily clean-up drop old rate-limit counters with one simple condition.
alter table rate_hits add column if not exists created_at timestamptz not null default now();
create index if not exists rate_hits_created_idx on rate_hits (created_at);
