-- Read only the newest health snapshot per enrolled ID. The previous DISTINCT ON
-- scanned the entire health table and made the status endpoint time out.
create or replace view public.fr_ping_status with (security_invoker = true) as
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
)
select now() as checked_at, ids.ops_agent_id, e.email, health.device_model,
       coalesce(pings.last15, 0) as last15,
       coalesce(pings.last30, 0) as last30,
       coalesce(pings.today, 0) as today,
       coalesce(pings.total, 0) as total,
       medians.median_gap, pings.latest_upload_at
from ids
left join public.fr_email_enrollment e using (ops_agent_id)
left join lateral (
  select h.device_model
  from public.fr_mobile_health h
  where h.ops_agent_id = ids.ops_agent_id
  order by h.received_at desc
  limit 1
) health on true
left join pings using (ops_agent_id)
left join medians using (ops_agent_id);

do $$
begin
  if exists (
    select 1 from public.fr_ping_status s
    where s.device_model is distinct from (
      select h.device_model from public.fr_mobile_health h
      where h.ops_agent_id = s.ops_agent_id
      order by h.received_at desc limit 1
    )
  ) then
    raise exception 'fr_ping_status latest device model mismatch';
  end if;
end $$;
