with phones(label, ops_agent_id) as (
  values
    ('HYD 1', 'REDACTED_ID'), ('HYD 2', 'REDACTED_ID'),
    ('HYD 3', 'REDACTED_ID'), ('HYD 4', 'REDACTED_ID'),
    ('MMR 1', 'REDACTED_ID'), ('MMR 2', 'REDACTED_ID'),
    ('BLR 1', 'REDACTED_ID'), ('BLR 2', 'REDACTED_ID'),
    ('BLR 3', 'REDACTED_ID'), ('BLR 4', 'REDACTED_ID')
)
select p.label,
       p.ops_agent_id as test_id,
       count(m.id) as total_pings,
       max(m.captured_at) at time zone 'Asia/Kolkata' as last_capture_ist,
       max(m.received_at) at time zone 'Asia/Kolkata' as last_upload_ist,
       floor(extract(epoch from now() - max(m.received_at)) / 60)::integer
         as minutes_since_upload
from phones p
left join public.fr_mobile_ping m on m.ops_agent_id = p.ops_agent_id
group by p.label, p.ops_agent_id
order by p.ops_agent_id;
