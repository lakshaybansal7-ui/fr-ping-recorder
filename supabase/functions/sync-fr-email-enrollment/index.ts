import { createClient } from "npm:@supabase/supabase-js@2.95.0";
import { validRoster } from "./validation.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json", "cache-control": "no-store" },
});

Deno.serve(async request => {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const syncKey = Deno.env.get("FR_PING_SYNC_KEY");
  if (!syncKey || request.headers.get("x-sync-key") !== syncKey) {
    const bearer = request.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
    if (!bearer) return json({ error: "Unauthorized" }, 401);
    const userResponse = await fetch("https://example.invalid", {
      headers: { authorization: `Bearer ${bearer}` },
    });
    if (!userResponse.ok) return json({ error: "Unauthorized" }, 401);
    const user = await userResponse.json();
    if (user.email !== "user@example.com" || !user.email_verified)
      return json({ error: "Unauthorized" }, 401);
  }
  if (Number(request.headers.get("content-length") || 0) > 50_000) return json({ error: "Batch too large" }, 413);

  let payload: { rows?: unknown };
  try { payload = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  if (!validRoster(payload?.rows)) return json({ error: "Invalid FR roster" }, 400);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } });
  // ponytail: one page covers the pilot; paginate when the allowlist reaches 1,000.
  const { data: existing, error } = await admin.from("fr_email_enrollment")
    .select("email,ops_agent_id").limit(1000);
  if (error || !existing || existing.length === 1000) return json({ error: "Enrollment lookup failed" }, 503);
  const byId = new Map(existing.map(row => [row.ops_agent_id, row]));
  const byEmail = new Map(existing.map(row => [row.email, row]));
  const additions = [];
  let conflicts = 0;
  for (const row of payload.rows) {
    const oldId = byId.get(row.ops_agent_id), oldEmail = byEmail.get(row.email);
    if (oldId?.email === row.email) continue;
    // ponytail: preserve verified identities; review email/OA changes before migration.
    if (oldId || oldEmail) conflicts++;
    else additions.push(row);
  }

  const now = new Date().toISOString();
  if (additions.length) {
    const { error: insertError } = await admin.from("fr_email_enrollment")
      .insert(additions.map(row => ({ ...row, active: true, synced_at: now })));
    if (insertError) return json({ error: "Enrollment insert failed" }, 503);
  }
  const { data: devices, error: deviceError } = await admin.from("fr_mobile_device")
    .select("ops_agent_id").eq("active", true).limit(1000);
  if (deviceError || !devices || devices.length === 1000)
    return json({ error: "Device lookup failed" }, 503);
  // ponytail: one latest-ping query per pilot FR; batch in SQL if the fleet exceeds 100.
  const rosterIds = new Set(payload.rows.map(row => row.ops_agent_id));
  const ids = [...new Set(devices.map(device => device.ops_agent_id))]
    .filter(id => rosterIds.has(id));
  const pings = await Promise.all(ids.map(id => admin.from("fr_mobile_ping")
    .select("captured_at").eq("ops_agent_id", id)
    .order("captured_at", { ascending: false }).limit(1).maybeSingle()));
  if (pings.some(result => result.error)) return json({ error: "Ping lookup failed" }, 503);
  const staleDevices = ids.flatMap((ops_agent_id, index) => {
    const last_ping_at = pings[index].data?.captured_at;
    return last_ping_at && Date.now() - Date.parse(last_ping_at) > 30 * 60_000
      ? [{ ops_agent_id, last_ping_at }] : [];
  });
  const nowMs = Date.now();
  const day = new Date(nowMs + 330 * 60_000).toISOString().slice(0, 10);
  const dayStartMs = Date.parse(`${day}T07:00:00+05:30`);
  const from = new Date(Math.min(dayStartMs, nowMs - 3 * 3_600_000)).toISOString();
  const counts = await Promise.all(staleDevices.map(device => admin.from("fr_mobile_ping")
    .select("captured_at").eq("ops_agent_id", device.ops_agent_id)
    .gte("captured_at", from).lte("captured_at", new Date(nowMs).toISOString())
    .limit(1000)));
  // ponytail: 1,000 fixes per FR per day covers three-minute sampling; paginate if that changes.
  if (counts.some(result => result.error || !result.data || result.data.length === 1000))
    return json({ error: "Ping count lookup failed" }, 503);
  const stale = staleDevices.map((device, index) => {
    const times = counts[index].data!.map(row => Date.parse(row.captured_at));
    return { ...device,
      pings_1h: times.filter(time => time >= nowMs - 3_600_000).length,
      pings_3h: times.filter(time => time >= nowMs - 3 * 3_600_000).length,
      pings_today: times.filter(time => time >= dayStartMs).length,
    };
  });
  return json({ ok: true, source_rows: payload.rows.length, added: additions.length,
    identity_conflicts: conflicts, existing_kept: existing.length, stale });
});
