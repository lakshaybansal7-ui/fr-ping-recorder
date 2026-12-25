import { createClient } from "npm:@supabase/supabase-js@2.95.0";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json", "cache-control": "no-store" },
});

const timestamp = (value: unknown, optional = false): string | null | undefined => {
  if (optional && value == null) return null;
  if (typeof value !== "string") return undefined;
  const millis = Date.parse(value);
  if (!Number.isFinite(millis) || millis > Date.now() + 86_400_000 ||
      millis < Date.now() - 31 * 86_400_000) return undefined;
  return new Date(millis).toISOString();
};

Deno.serve(async request => {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const token = request.headers.get("x-device-token")?.trim().toLowerCase() ?? "";
  if (!/^[0-9a-f]{64}$/.test(token)) return json({ error: "Unauthorized" }, 401);
  if (Number(request.headers.get("content-length") || 0) > 5_000)
    return json({ error: "Payload too large" }, 413);

  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  const hash = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );
  const { data: device, error: lookupError } = await admin.from("fr_mobile_device")
    .select("ops_agent_id,active").eq("token_hash", hash).maybeSingle();
  if (lookupError) return json({ error: "Device lookup failed" }, 503);
  if (!device?.active) return json({ error: "Unauthorized" }, 401);

  const raw = await request.text();
  if (raw.length > 5_000) return json({ error: "Payload too large" }, 413);
  let body: Record<string, unknown>;
  try { body = JSON.parse(raw); }
  catch { return json({ error: "Invalid JSON" }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body))
    return json({ error: "Invalid payload" }, 400);
  const clientAt = timestamp(body.client_at);
  const lastFixAt = timestamp(body.last_fix_at, true);
  const lastUploadAt = timestamp(body.last_upload_at, true);
  if (!clientAt || lastFixAt === undefined || lastUploadAt === undefined ||
      typeof body.app_version !== "string" || !/^[0-9A-Za-z._-]{1,20}$/.test(body.app_version) ||
      typeof body.device_model !== "string" || body.device_model.length < 1 ||
      body.device_model.length > 80 ||
      typeof body.service_running !== "boolean" ||
      typeof body.battery_exempt !== "boolean" ||
      typeof body.background_restricted !== "boolean" ||
      typeof body.precise_location !== "boolean" ||
      typeof body.notifications_enabled !== "boolean" ||
      (body.last_error != null && (typeof body.last_error !== "string" ||
        body.last_error.length > 160)) ||
      typeof body.diagnostics !== "string" || body.diagnostics.length > 3_000)
    return json({ error: "Invalid payload" }, 400);

  const { error } = await admin.from("fr_mobile_health").insert({
    token_hash: hash,
    ops_agent_id: device.ops_agent_id,
    app_version: body.app_version,
    device_model: body.device_model,
    client_at: clientAt,
    service_running: body.service_running,
    last_fix_at: lastFixAt,
    last_upload_at: lastUploadAt,
    last_error: body.last_error ?? null,
    battery_exempt: body.battery_exempt,
    background_restricted: body.background_restricted,
    precise_location: body.precise_location,
    notifications_enabled: body.notifications_enabled,
    diagnostics: body.diagnostics,
  });
  if (error) return json({ error: "Health write failed" }, 503);
  return json({ ok: true });
});
