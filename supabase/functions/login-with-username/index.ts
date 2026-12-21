import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

function readKeyMap(name: string): Record<string, string> {
  const raw = Deno.env.get(name);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (error) {
    console.error(`Could not parse ${name}`, error);
    return {};
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  try {
    const body = await req.json();
    const loginId = String(body?.username ?? "").trim().toUpperCase();
    const password = body?.password;

    if (!/^[A-Z0-9_-]{3,40}$/.test(loginId) || typeof password !== "string" || !password) {
      return json({ error: "Enter your User ID and password." }, 400);
    }

    const url = Deno.env.get("SUPABASE_URL");
    const secretKeys = readKeyMap("SUPABASE_SECRET_KEYS");
    const publishableKeys = readKeyMap("SUPABASE_PUBLISHABLE_KEYS");
    const serviceKey = secretKeys.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
    const publicKey = publishableKeys.default || Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");

    if (!url || !serviceKey || !publicKey) {
      console.error("Username login configuration missing", {
        hasUrl: !!url, hasSecretKey: !!serviceKey, hasPublishableKey: !!publicKey,
        secretKeyNames: Object.keys(secretKeys), publishableKeyNames: Object.keys(publishableKeys),
      });
      return json({ error: "Username login is not configured correctly. Please contact the TYAARA owner." }, 500);
    }

    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: member, error: memberError } = await admin
      .from("org_memberships")
      .select("user_id, active")
      .ilike("username", loginId)
      .maybeSingle();

    if (memberError) {
      console.error("Username membership lookup failed", memberError);
      return json({ error: "Could not look up this User ID. Please try again." }, 500);
    }
    if (!member || !member.active) {
      console.warn("Username not found or inactive", loginId);
      return json({ error: "User ID not found or inactive. Check the ID with your TYAARA owner." }, 401);
    }

    const { data: authUser, error: authError } = await admin.auth.admin.getUserById(member.user_id);
    const email = authUser?.user?.email;
    if (authError || !email) {
      console.error("Auth user lookup failed for membership", authError);
      return json({ error: "This User ID is not linked to a valid login account. Contact the TYAARA owner." }, 401);
    }

    const publicClient = createClient(url, publicKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await publicClient.auth.signInWithPassword({ email, password });

    if (error || !data.session) {
      console.warn("Password sign-in failed for username", loginId, error?.message);
      return json({ error: "Password was not accepted for this User ID. Use the password for its linked Supabase login account." }, 401);
    }

    return json({
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
      token_type: data.session.token_type,
      expires_in: data.session.expires_in,
    });
  } catch (error) {
    console.error("Unexpected username login error", error);
    return json({ error: "Username sign-in could not be completed. Check the Edge Function logs." }, 500);
  }
});
