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
  return Object.values(map).find((v) => typeof v === "string" && v.length > 0);
}
function jwtSubject(token: string): string | null {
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
    const secrets = keyMap("SUPABASE_SECRET_KEYS");
    const publicKeys = keyMap("SUPABASE_PUBLISHABLE_KEYS");
    const serviceKey = firstKey(secrets) || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
    const authKey = firstKey(publicKeys) || Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || serviceKey;
    if (!url || !serviceKey || !authKey) return json({ error: "Account reset service is not configured." }, 500);

    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\\s+/i, "");
    const callerId = jwtSubject(token);
    if (!callerId) return json({ error: "Your TYAARA session is missing or expired. Sign in again." }, 401);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const body = await req.json();
    const orgId = String(body?.org_id || "");
    const memberId = String(body?.member_id || "");
    const newUsername = String(body?.new_username || "").trim().toUpperCase();
    const newPassword = body?.new_password;
    const newDisplayName = String(body?.new_display_name || "").trim();
    const adminUsername = String(body?.admin_username || "").trim().toUpperCase();
    const adminPassword = body?.admin_password;

    if (!orgId || !memberId || !/^[A-Z0-9_-]{3,40}$/.test(newUsername) ||
        (newDisplayName.length > 0 && newDisplayName.length > 80) ||
        (newPassword !== undefined && newPassword !== null && newPassword !== "" &&
          (typeof newPassword !== "string" || newPassword.length < 8)) ||
        !/^[A-Z0-9_-]{3,40}$/.test(adminUsername) || typeof adminPassword !== "string" || !adminPassword) {
      return json({ error: "Enter a valid new User ID. If changing the password too, it must be at least 8 characters. Admin verification is required." }, 400);
    }

    const { data: caller, error: callerError } = await admin.from("org_memberships")
      .select("user_id,org_id,role,active").eq("user_id", callerId).eq("org_id", orgId).eq("active", true).maybeSingle();
    if (callerError || !caller || caller.role !== "admin") return json({ error: "Only a signed-in active organization admin can reset accounts." }, 403);

    const { data: credentialAdmin, error: credentialError } = await admin.from("org_memberships")
      .select("user_id,role,active").eq("org_id", orgId).eq("username", adminUsername).eq("active", true).maybeSingle();
    if (credentialError || !credentialAdmin || credentialAdmin.role !== "admin") {
      return json({ error: "The confirming User ID is not an active admin account." }, 401);
    }
    const { data: adminAuthUser, error: adminUserError } = await admin.auth.admin.getUserById(credentialAdmin.user_id);
    const adminEmail = adminAuthUser?.user?.email;
    if (adminUserError || !adminEmail) return json({ error: "Could not verify the admin account." }, 401);
    const authClient = createClient(url, authKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: signedIn, error: passwordError } = await authClient.auth.signInWithPassword({ email: adminEmail, password: adminPassword });
    if (passwordError || signedIn.user?.id !== credentialAdmin.user_id) {
      return json({ error: "Admin User ID or password is incorrect." }, 401);
    }
    await authClient.auth.signOut();

    const { data: target, error: targetError } = await admin.from("org_memberships")
      .select("id,user_id,username,display_name,role").eq("id", memberId).eq("org_id", orgId).maybeSingle();
    if (targetError || !target) return json({ error: "Selected account was not found in this organization." }, 404);
    if (target.role === "admin" && target.user_id === callerId) {
      return json({ error: "Use a different admin account to reset the currently signed-in admin." }, 400);
    }

    const { data: duplicate, error: duplicateError } = await admin.from("org_memberships")
      .select("id").eq("org_id", orgId).eq("username", newUsername).neq("id", memberId).maybeSingle();
    if (duplicateError) return json({ error: "Could not check User ID availability." }, 500);
    if (duplicate) return json({ error: "That User ID is already in use. Choose another." }, 409);

    const { error: membershipUpdateError } = await admin.from("org_memberships")
      .update({ username: newUsername, ...(newDisplayName ? { display_name: newDisplayName } : {}) }).eq("id", memberId).eq("org_id", orgId);
    if (membershipUpdateError) return json({ error: "Could not update the User ID: " + membershipUpdateError.message }, 400);

    // Only change Supabase Auth when login credentials actually changed.
    // A display-name-only edit must not be rolled back by an unnecessary Auth update.
    const usernameChanged = newUsername !== String(target.username || "").trim().toUpperCase();
    const passwordChanged = typeof newPassword === "string" && newPassword.length > 0;
    if (usernameChanged || passwordChanged) {
      const authChanges: Record<string, unknown> = {
        ...(usernameChanged ? {
          email: newUsername.toLowerCase() + "@accounts.tyaara.app",
          email_confirm: true,
          user_metadata: { tyaara_username: newUsername },
        } : {}),
        ...(passwordChanged ? { password: newPassword } : {}),
      };
      const { error: authUpdateError } = await admin.auth.admin.updateUserById(target.user_id, authChanges);
      if (authUpdateError) {
        // Restore only the login ID; preserve the independently requested display-name edit.
        await admin.from("org_memberships").update({ username: target.username }).eq("id", memberId).eq("org_id", orgId);
        return json({ error: "Credential update failed. The previous User ID was restored; the display name was saved if it was changed. " + authUpdateError.message }, 400);
      }
    }
    return json({ success: true, username: newUsername, display_name: newDisplayName || undefined });
  } catch (error) {
    console.error("admin-reset-tyaara-user failed", error);
    return json({ error: error instanceof Error ? error.message : "Account reset failed." }, 500);
  }
});
