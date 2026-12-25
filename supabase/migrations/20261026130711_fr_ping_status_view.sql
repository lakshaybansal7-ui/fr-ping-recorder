-- Aggregates only: no coordinates or device tokens leave the pilot database.
create view public.fr_ping_status with (security_invoker = true) as
with ids as (
  select ops_agent_id from public.fr_mobile_device
  union
  select ops_agent_id from public.fr_mobile_ping
), pings as (
  select ops_agent_id,
         count(*) as total,
         count(*) filter (where received_at >= now() - interval '15 minutes') as last15,
         count(*) filter (where received_at >= now() - interval '30 minutes') as last30,
         count(*) filter (where (received_at at time zone 'Asia/Kolkata')::date =
                                (now() at time zone 'Asia/Kolkata')::date) as today,
         max(received_at) as latest_upload_at
  from public.fr_mobile_ping
  group by ops_agent_id
), gaps as (
  select ops_agent_id,
         extract(epoch from captured_at - lag(captured_at) over
           (partition by ops_agent_id order by captured_at)) / 60 as minutes
  from public.fr_mobile_ping
  where (captured_at at time zone 'Asia/Kolkata')::date =
        (now() at time zone 'Asia/Kolkata')::date
), medians as (
  select ops_agent_id,
         round((percentile_cont(0.5) within group (order by minutes))::numeric, 1) as median_gap
  from gaps
  where minutes is not null
  group by ops_agent_id
), health as (
  select distinct on (ops_agent_id) ops_agent_id, device_model
  from public.fr_mobile_health
  order by ops_agent_id, received_at desc
)
select now() as checked_at, ids.ops_agent_id, e.email, health.device_model,
       coalesce(pings.last15, 0) as last15,
       coalesce(pings.last30, 0) as last30,
       coalesce(pings.today, 0) as today,
       coalesce(pings.total, 0) as total,
       medians.median_gap, pings.latest_upload_at
from ids
left join public.fr_email_enrollment e using (ops_agent_id)
left join health using (ops_agent_id)
left join pings using (ops_agent_id)
left join medians using (ops_agent_id);

revoke all on public.fr_ping_status from public, anon, authenticated;
grant select on public.fr_ping_status to service_role;
