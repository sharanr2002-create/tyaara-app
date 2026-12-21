import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

function keyMap(name: string): Record<string, string> {
  try {
    const value = Deno.env.get(name);
    if (!value) return {};
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function firstKey(map: Record<string, string>): string | undefined {
  if (typeof map.default === "string" && map.default) return map.default;
  return Object.values(map).find((value) => typeof value === "string" && value.length > 0);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  // Safe health check: confirms the deployed function is reachable without exposing secrets.
  if (req.method === "GET") {
    return json({ ok: true, function: "username-login", message: "TYAARA username login endpoint is reachable." });
  }

  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  try {
    const body = await req.json();
    const username = String(body?.username ?? "").trim().toUpperCase();
    const password = body?.password;

    if (!/^[A-Z0-9_-]{3,40}$/.test(username) || typeof password !== "string" || password.length === 0) {
      return json({ error: "Enter your User ID and password." }, 400);
    }

    const url = Deno.env.get("SUPABASE_URL");
    const secretKeys = keyMap("SUPABASE_SECRET_KEYS");
    const publishableKeys = keyMap("SUPABASE_PUBLISHABLE_KEYS");
    const serviceKey =
      firstKey(secretKeys) ||
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ||
      Deno.env.get("SUPABASE_SECRET_KEY");

    // Auth needs a public API key. On projects where only the server key is exposed
    // to Edge Functions, use it server-side as the fallback; never send it to the browser.
    const authKey =
      firstKey(publishableKeys) ||
      Deno.env.get("SUPABASE_ANON_KEY") ||
      Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ||
      serviceKey;

    if (!url || !serviceKey || !authKey) {
      console.error("username-login: required Supabase environment is missing", {
        hasUrl: Boolean(url),
        hasServerKey: Boolean(serviceKey),
        hasAuthKey: Boolean(authKey),
        secretKeyNames: Object.keys(secretKeys),
        publishableKeyNames: Object.keys(publishableKeys),
      });
      return json({
        error: "Username login is not configured on the server.",
        diagnostic: {
          hasUrl: Boolean(url),
          hasServerKey: Boolean(serviceKey),
          hasAuthKey: Boolean(authKey),
        },
      }, 500);
    }

    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: member, error: memberError } = await admin
      .from("org_memberships")
      .select("user_id, active")
      .eq("username", username)
      .limit(1)
      .maybeSingle();

    if (memberError) {
      console.error("username-login membership lookup failed", memberError);
      return json({
        error: "Could not look up this User ID in TYAARA.",
        diagnostic: {
          code: memberError.code ?? null,
          message: memberError.message ?? null,
          details: memberError.details ?? null,
          hint: memberError.hint ?? null,
        },
      }, 500);
    }

    if (!member || !member.active) {
      return json({ error: "User ID not found or inactive. Check the ID with your TYAARA administrator." }, 401);
    }

    const { data: authUser, error: authError } = await admin.auth.admin.getUserById(member.user_id);
    const email = authUser?.user?.email;
    if (authError || !email) {
      console.error("username-login auth user lookup failed", authError);
      return json({ error: "This User ID is not linked to an active Supabase login account." }, 401);
    }

    const authClient = createClient(url, authKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: sessionData, error: signInError } = await authClient.auth.signInWithPassword({
      email,
      password,
    });

    if (signInError || !sessionData.session) {
      console.warn("username-login password sign-in rejected", {
        username,
        message: signInError?.message ?? "No session returned",
      });
      return json({ error: "Password was not accepted for this User ID." }, 401);
    }

    return json({
      access_token: sessionData.session.access_token,
      refresh_token: sessionData.session.refresh_token,
      token_type: sessionData.session.token_type,
      expires_in: sessionData.session.expires_in,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("username-login unexpected failure", message);
    return json({ error: "Username login failed inside the Edge Function.", diagnostic: { message } }, 500);
  }
});
