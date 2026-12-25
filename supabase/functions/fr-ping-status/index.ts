import { createClient } from "npm:@supabase/supabase-js@2.95.0";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json", "cache-control": "no-store" },
});

Deno.serve(async request => {
  if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
  const bearer = request.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
  if (!bearer) return json({ error: "Unauthorized" }, 401);
  const google = await fetch("https://example.invalid", {
    headers: { authorization: `Bearer ${bearer}` },
  });
  if (!google.ok) return json({ error: "Unauthorized" }, 401);
  const user = await google.json();
  if (user.email !== "user@example.com" || !user.email_verified)
    return json({ error: "Unauthorized" }, 401);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } });
  // ponytail: one page covers the pilot; paginate if enrolled IDs approach 500.
  const { data, error } = await admin.from("fr_ping_status").select("*").limit(501);
  if (error || !data || data.length >= 500) return json({ error: "Status lookup failed" }, 503);
  return json({ checked_at: data[0]?.checked_at ?? new Date().toISOString(), rows: data });
});
