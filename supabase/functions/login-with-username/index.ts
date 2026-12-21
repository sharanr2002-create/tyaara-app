import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const { username, password } = await req.json();
    const loginId = String(username ?? "").trim().toUpperCase();
    if (!/^[A-Z0-9_-]{3,40}$/.test(loginId) || typeof password !== "string" || password.length < 1) {
      return json({ error: "Invalid User ID or password." }, 400);
    }

    const url = Deno.env.get("SUPABASE_URL")!;
    const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    const publishableKeys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? secretKeys.default;
    const publicKey = Deno.env.get("SUPABASE_ANON_KEY") ?? publishableKeys.default;
    if (!serviceKey || !publicKey) return json({ error: "Server authentication is not configured." }, 500);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: member, error: memberError } = await admin
      .from("org_memberships")
      .select("user_id, active")
      .ilike("username", loginId)
      .maybeSingle();

    if (memberError || !member || !member.active) {
      return json({ error: "Invalid User ID or password." }, 401);
    }

    const { data: authUser, error: authError } = await admin.auth.admin.getUserById(member.user_id);
    const email = authUser?.user?.email;
    if (authError || !email) return json({ error: "Invalid User ID or password." }, 401);

    const publicClient = createClient(url, publicKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await publicClient.auth.signInWithPassword({ email, password });
    if (error || !data.session) return json({ error: "Invalid User ID or password." }, 401);

    return json({
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
      token_type: data.session.token_type,
      expires_in: data.session.expires_in,
    });
  } catch {
    return json({ error: "Invalid User ID or password." }, 400);
  }
});
