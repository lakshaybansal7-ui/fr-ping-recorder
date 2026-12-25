import { createClient } from "npm:@supabase/supabase-js@2.95.0";
import { validPoint, type Point } from "./validation.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

const sha256 = async (value: string) => {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
};

Deno.serve(async request => {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const token = request.headers.get("x-device-token") || "";
  if (!/^[0-9a-f]{64}$/.test(token)) return json({ error: "Unauthorized" }, 401);
  if (Number(request.headers.get("content-length") || 0) > 20_000) return json({ error: "Batch too large" }, 413);

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );
  const { data: device, error: deviceError } = await admin.from("fr_mobile_device")
    .select("ops_agent_id,active").eq("token_hash", await sha256(token)).maybeSingle();
  if (deviceError || !device?.active) return json({ error: "Unauthorized" }, 401);

  const raw = await request.text();
  if (raw.length > 20_000) return json({ error: "Batch too large" }, 413);
  let payload: { points?: unknown[] };
  try { payload = JSON.parse(raw); } catch { return json({ error: "Invalid JSON" }, 400); }
  if (!Array.isArray(payload?.points) || !payload.points.length || payload.points.length > 50 ||
      !payload.points.every(point => validPoint(point))) return json({ error: "Invalid points" }, 400);

  const rows = (payload.points as Point[]).map(point => ({
    id: point.id,
    ops_agent_id: device.ops_agent_id,
    captured_at: point.captured_at,
    lat: point.lat,
    lng: point.lng,
    accuracy_m: point.accuracy_m,
  }));
  const { error } = await admin.from("fr_mobile_ping")
    .upsert(rows, { onConflict: "id", ignoreDuplicates: true });
  if (error) return json({ error: "Ping write failed" }, 503);

  // ponytail: per-batch cleanup is fine for a pilot; use a daily job at fleet scale.
  const cutoff = new Date(Date.now() - 31 * 86_400_000).toISOString();
  const { error: cleanupError } = await admin.from("fr_mobile_ping")
    .delete().lt("captured_at", cutoff);
  if (cleanupError) console.error("Ping retention cleanup failed", cleanupError);
  return json({ ok: true, accepted: rows.length });
});
