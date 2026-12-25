-- Separate pilot health snapshots. No GPS coordinates or plaintext device tokens.
create table public.fr_mobile_health (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null check (token_hash ~ '^[0-9a-f]{64}$'),
  ops_agent_id text not null check (ops_agent_id ~ '^[0-9]+$'),
  app_version text not null check (length(app_version) between 1 and 20),
  device_model text not null check (length(device_model) between 1 and 80),
  client_at timestamptz not null,
  service_running boolean not null,
  last_fix_at timestamptz,
  last_upload_at timestamptz,
  last_error text check (length(last_error) <= 160),
  battery_exempt boolean not null,
  background_restricted boolean not null,
  precise_location boolean not null,
  notifications_enabled boolean not null,
  diagnostics text not null check (length(diagnostics) <= 3000),
  received_at timestamptz not null default now()
);

create index fr_mobile_health_agent_time_idx
  on public.fr_mobile_health (ops_agent_id, received_at desc);

alter table public.fr_mobile_health enable row level security;
revoke all on public.fr_mobile_health from anon, authenticated;
grant select, insert on public.fr_mobile_health to service_role;

comment on table public.fr_mobile_health is
  'Private five-minute FR phone health snapshots; no GPS coordinates or plaintext tokens.';
