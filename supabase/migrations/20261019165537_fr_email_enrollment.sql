-- Private, reviewed Hawkish email -> GPS OA_ID allowlist for one-time device enrollment.
create table public.fr_email_enrollment (
  email text primary key check (email = lower(email) and position('@' in email) > 1),
  ops_agent_id text not null unique check (ops_agent_id ~ '^[0-9]+$'),
  active boolean not null default true,
  synced_at timestamptz not null default now()
);

alter table public.fr_email_enrollment enable row level security;
revoke all on public.fr_email_enrollment from anon, authenticated;
grant select on public.fr_email_enrollment to service_role;
grant insert on public.fr_mobile_device to service_role;

comment on table public.fr_email_enrollment is
  'Reviewed FR email allowlist, copied from Hawkish for OTP device enrollment only.';
