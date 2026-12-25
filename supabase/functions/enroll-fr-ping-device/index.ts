import { createClient } from "npm:@supabase/supabase-js@2.95.0";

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
  const jwt = request.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
  if (!jwt) return json({ error: "Login required" }, 401);

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );
  const { data: { user }, error: authError } = await admin.auth.getUser(jwt);
  if (authError || !user?.email || !user.email_confirmed_at)
    return json({ error: "Verified email login required" }, 401);

  const email = user.email.trim().toLowerCase();
  const { data: enrollment, error: lookupError } = await admin.from("fr_email_enrollment")
    .select("ops_agent_id,active").eq("email", email).maybeSingle();
  if (lookupError) return json({ error: "Enrollment unavailable" }, 503);
  if (!enrollment?.active) return json({ error: "Email not in active FR roster" }, 403);

  // Keep the pilot's existing ping endpoint and token format unchanged.
  const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte =>
    byte.toString(16).padStart(2, "0")).join("");
  const { error: insertError } = await admin.from("fr_mobile_device").insert({
    token_hash: await sha256(token), ops_agent_id: enrollment.ops_agent_id,
  });
  if (insertError) return json({ error: "Device enrollment failed" }, 503);
  return json({ token });
});
