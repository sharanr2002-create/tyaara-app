import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

function keyMap(name: string): Record<string, string> {
  try {
    const parsed = JSON.parse(Deno.env.get(name) || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}
function firstKey(map: Record<string, string>): string | undefined {
  if (typeof map.default === "string" && map.default) return map.default;
  return Object.values(map).find((value) => typeof value === "string" && value.length > 0);
}

// The Edge Gateway verifies the JWT when verify_jwt=true. Read its verified
// subject claim locally; do not call GoTrue getUser() from this stateless function.
function verifiedJwtSubject(token: string): string | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const normalized = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
    const claims = JSON.parse(atob(padded));
    if (typeof claims.sub !== "string" || !claims.sub || claims.role !== "authenticated") return null;
    if (typeof claims.exp === "number" && claims.exp * 1000 <= Date.now()) return null;
    return claims.sub;
  } catch { return null; }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const secretKeys = keyMap("SUPABASE_SECRET_KEYS");
    const serviceKey = firstKey(secretKeys) ||
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\\s+/i, "");
    if (!url || !serviceKey) return json({ error: "Account service is not configured on the server." }, 500);
    if (!token) return json({ error: "Your TYAARA login session is missing. Sign in again." }, 401);

    const callerId = verifiedJwtSubject(token);
    if (!callerId) return json({ error: "Your TYAARA login session is invalid or expired. Sign in again." }, 401);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const body = await req.json();
    const requestedOrgId = String(body?.org_id || "");
    const username = String(body?.username || "").trim().toUpperCase();
    const password = body?.password;
    const displayName = String(body?.display_name || "").trim();
    const accountType = String(body?.account_type || "");
    const permissions = body?.permissions && typeof body.permissions === "object" ? body.permissions : {};

    if (!requestedOrgId || !/^[A-Z0-9_-]{3,40}$/.test(username) ||
        typeof password !== "string" || password.length < 8 || !displayName) {
      return json({ error: "Enter a valid User ID, display name and password of at least 8 characters." }, 400);
    }
    if (!["admin", "employee", "worker", "vendor"].includes(accountType)) {
      return json({ error: "Invalid account type." }, 400);
    }

    const { data: creator, error: creatorError } = await admin
      .from("org_memberships")
      .select("id,org_id,role,active")
      .eq("user_id", callerId)
      .eq("org_id", requestedOrgId)
      .eq("active", true)
      .maybeSingle();
    if (creatorError) {
      console.error("Account creator membership lookup failed", creatorError.message);
      return json({ error: "Could not verify your admin permissions. Please refresh TYAARA and try again." }, 500);
    }
    if (!creator || creator.role !== "admin") {
      return json({ error: "Only an active TYAARA admin can create accounts." }, 403);
    }
    const orgId = creator.org_id;

    const { data: existing, error: existingError } = await admin
      .from("org_memberships").select("id").eq("org_id", orgId).eq("username", username).maybeSingle();
    if (existingError) return json({ error: "Could not verify User ID availability." }, 500);
    if (existing) return json({ error: "That User ID is already in use. Choose another." }, 409);

    const email = username.toLowerCase() + "@accounts.tyaara.app";
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email, password, email_confirm: true,
      user_metadata: { tyaara_username: username, display_name: displayName },
    });
    if (createError || !created.user) {
      console.error("TYAARA auth account creation failed", createError?.message);
      return json({ error: createError?.message || "Could not create login account." }, 400);
    }

    const role = accountType === "admin" ? "admin" : "employee";
    const allowed = ["none", "view", "add", "edit", "full"];
    const cleanPermissions = accountType === "admin"
      ? { transactions: "full", events: "full", vendors: "full", workers: "full", reports: "full", financial_visibility: "full" }
      : {
          transactions: allowed.includes(permissions.transactions) ? permissions.transactions : "none",
          events: allowed.includes(permissions.events) ? permissions.events : "none",
          vendors: allowed.includes(permissions.vendors) ? permissions.vendors : "none",
          workers: allowed.includes(permissions.workers) ? permissions.workers : "none",
          reports: allowed.includes(permissions.reports) ? permissions.reports : "none",
          financial_visibility: ["none", "limited", "full"].includes(permissions.financial_visibility)
            ? permissions.financial_visibility : "none",
        };

    const { error: membershipError } = await admin.from("org_memberships").insert({
      org_id: orgId, user_id: created.user.id, username, display_name: displayName,
      role, account_type: accountType, active: true, permissions: cleanPermissions,
    });
    if (membershipError) {
      await admin.auth.admin.deleteUser(created.user.id);
      console.error("TYAARA membership insert failed", membershipError.message);
      return json({ error: "Account creation was rolled back because its TYAARA membership could not be saved: " + membershipError.message }, 400);
    }
    return json({ success: true, username, account_type: accountType });
  } catch (error) {
    console.error("create-tyaara-user failed", error);
    return json({ error: error instanceof Error ? error.message : "Account creation failed." }, 500);
  }
});
