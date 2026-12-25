import { createClient } from "npm:@supabase/supabase-js@2.95.0";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json", "cache-control": "no-store" },
});

Deno.serve(async request => {
  if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
  const key = Deno.env.get("FR_PING_SYNC_KEY");
  if (!key || request.headers.get("x-sync-key") !== key) return json({ error: "Unauthorized" }, 401);

  const url = new URL(request.url);
  const since = url.searchParams.get("since") || "";
  const before = url.searchParams.get("before") || "";
  const offset = Number(url.searchParams.get("offset") || 0);
  const start = Date.parse(since), end = Date.parse(before);
  if (!/^\d{4}-\d{2}-\d{2}T.*Z$/.test(since) || !/^\d{4}-\d{2}-\d{2}T.*Z$/.test(before) ||
      !Number.isFinite(start) || !Number.isFinite(end) || start >= end ||
      start < Date.now() - 32 * 86400_000 || end > Date.now() + 60_000 ||
      !Number.isInteger(offset) || offset < 0 || offset > 2_000_000)
    return json({ error: "Invalid range" }, 400);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } });
  const { data, error } = await admin.from("fr_mobile_ping")
    .select("id,ops_agent_id,captured_at,received_at,lat,lng,accuracy_m")
    .gte("received_at", since).lt("received_at", before)
    .order("received_at").order("id").range(offset, offset + 999);
  if (error) return json({ error: "Ping export failed" }, 503);
  return json({ rows: data });
});
