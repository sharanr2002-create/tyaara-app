import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!url || !serviceKey || !token) return json({ error: "Missing server configuration or login session." }, 401);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData.user) return json({ error: "Your login session is invalid. Sign in again." }, 401);

    const body = await req.json();
    const orgId = String(body?.org_id || "");
    const username = String(body?.username || "").trim().toUpperCase();
    const password = body?.password;
    const displayName = String(body?.display_name || "").trim();
    const accountType = String(body?.account_type || "");
    const permissions = body?.permissions && typeof body.permissions === "object" ? body.permissions : {};

    if (!orgId || !/^[A-Z0-9_-]{3,40}$/.test(username) || typeof password !== "string" || password.length < 8 || !displayName) {
      return json({ error: "Enter a valid User ID, display name and password of at least 8 characters." }, 400);
    }
    if (!["admin", "employee", "worker", "vendor"].includes(accountType)) return json({ error: "Invalid account type." }, 400);

    const { data: creator, error: creatorError } = await admin
      .from("org_memberships")
      .select("id,role,active")
      .eq("org_id", orgId)
      .eq("user_id", authData.user.id)
      .eq("active", true)
      .maybeSingle();
    if (creatorError || !creator || creator.role !== "admin") return json({ error: "Only an active TYAARA admin can create accounts." }, 403);

    const { data: existing, error: existingError } = await admin
      .from("org_memberships").select("id").eq("org_id", orgId).eq("username", username).maybeSingle();
    if (existingError) return json({ error: "Could not verify User ID availability." }, 500);
    if (existing) return json({ error: "That User ID is already in use. Choose another." }, 409);

    // The user signs in with the TYAARA User ID. This private synthetic email
    // is only an internal Supabase Auth identifier and is never shown as login.
    const email = username.toLowerCase() + "@accounts.tyaara.app";
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email, password, email_confirm: true, user_metadata: { tyaara_username: username, display_name: displayName },
    });
    if (createError || !created.user) return json({ error: createError?.message || "Could not create login account." }, 400);

    const role = accountType === "admin" ? "admin" : "employee";
    const cleanPermissions = accountType === "admin"
      ? { transactions: "full", events: "full", vendors: "full", workers: "full", reports: "full", financial_visibility: "full" }
      : {
          transactions: ["none","view","add","edit","full"].includes(permissions.transactions) ? permissions.transactions : "none",
          events: ["none","view","add","edit","full"].includes(permissions.events) ? permissions.events : "none",
          vendors: ["none","view","add","edit","full"].includes(permissions.vendors) ? permissions.vendors : "none",
          workers: ["none","view","add","edit","full"].includes(permissions.workers) ? permissions.workers : "none",
          reports: ["none","view","add","edit","full"].includes(permissions.reports) ? permissions.reports : "none",
          financial_visibility: ["none","limited","full"].includes(permissions.financial_visibility) ? permissions.financial_visibility : "none",
        };

    const { error: membershipError } = await admin.from("org_memberships").insert({
      org_id: orgId, user_id: created.user.id, username, display_name: displayName,
      role, account_type: accountType, active: true, permissions: cleanPermissions,
    });
    if (membershipError) {
      await admin.auth.admin.deleteUser(created.user.id);
      console.error("TYAARA membership insert failed", membershipError);
      return json({ error: "Login account was rolled back because its TYAARA membership could not be saved: " + membershipError.message }, 400);
    }
    return json({ success: true, username, account_type: accountType });
  } catch (error) {
    console.error("create-tyaara-user failed", error);
    return json({ error: error instanceof Error ? error.message : "Account creation failed." }, 500);
  }
});
