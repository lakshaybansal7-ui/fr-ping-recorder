-- Raw phone pings for the FR Day Path collector. Keep separate from the
-- Databricks-owned daily snapshot, which is replaced on each sync.
create table public.fr_mobile_device (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  ops_agent_id text not null check (ops_agent_id ~ '^[0-9]+$'),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.fr_mobile_ping (
  id uuid primary key,
  ops_agent_id text not null check (ops_agent_id ~ '^[0-9]+$'),
  captured_at timestamptz not null,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  accuracy_m real not null check (accuracy_m between 0 and 1000),
  received_at timestamptz not null default now()
);

create index fr_mobile_ping_agent_time_idx
  on public.fr_mobile_ping (ops_agent_id, captured_at);
create index fr_mobile_ping_time_idx on public.fr_mobile_ping (captured_at);

alter table public.fr_mobile_device enable row level security;
alter table public.fr_mobile_ping enable row level security;
revoke all on public.fr_mobile_device, public.fr_mobile_ping from anon, authenticated;
grant select on public.fr_mobile_device to service_role;
grant select, insert, delete on public.fr_mobile_ping to service_role;

comment on table public.fr_mobile_device is
  'One revocable SHA-256 enrollment token per FR phone. Plaintext tokens are never stored here.';
comment on table public.fr_mobile_ping is
  'Private, append-only phone GPS pings for the FR Day Path website.';
