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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const secretKeys = keyMap("SUPABASE_SECRET_KEYS");
    const publishableKeys = keyMap("SUPABASE_PUBLISHABLE_KEYS");
    const serviceKey = firstKey(secretKeys) || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
    const authKey = firstKey(publishableKeys) || Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || serviceKey;
    if (!url || !serviceKey || !authKey) return json({ error: "Server authentication is not configured." }, 500);

    const authorization = req.headers.get("Authorization") || "";
    const accessToken = authorization.replace(/^Bearer\s+/i, "");
    if (!accessToken) return json({ error: "Sign in to TYAARA first." }, 401);

    // Supabase Edge Gateway has already verified this JWT because
    // verify_jwt=true for this function. Read the verified subject claim
    // locally instead of calling GoTrue getUser(), which can report
    // "Auth session missing" in stateless Edge Function clients.
    function jwtSubject(token: string): string | null {
      try {
        const parts = token.split(".");
        if (parts.length !== 3) return null;
        const normalized = parts[1].replace(/-/g, "+").replace(/_/g, "/");
        const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
        const claims = JSON.parse(atob(padded));
        if (typeof claims.sub !== "string" || !claims.sub) return null;
        if (claims.role !== "authenticated") return null;
        if (typeof claims.exp === "number" && claims.exp * 1000 <= Date.now()) return null;
        return claims.sub;
      } catch {
        return null;
      }
    }
    const callerId = jwtSubject(accessToken);
    if (!callerId) {
      return json({ error: "Your TYAARA login token is missing, invalid or expired. Sign out and sign in again." }, 401);
    }

    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const body = await req.json();
    const username = String(body?.username || "").trim().toUpperCase();
    const password = body?.password;
    const orgId = String(body?.org_id || "");
    const isRemovalVerification = body?.mode === "verify_transaction_removal";
    // Transaction removal verifies an EXISTING TYAARA admin account. It must
    // never run the new-user / password-change validation used by account setup.
    if (!/^[A-Z0-9_-]{3,40}$/.test(username) || typeof password !== "string" || password.length === 0 || !orgId) {
      return json({
        error: isRemovalVerification
          ? "Enter the existing admin User ID and password."
          : "Enter the admin User ID and password."
      }, 400);
    }

    // Require the active browser session to belong to an admin in this organization.
    const { data: callerMembership, error: callerMembershipError } = await admin
      .from("org_memberships").select("user_id,org_id,role,active")
      .eq("user_id", callerId).eq("org_id", orgId).eq("active", true).maybeSingle();
    if (callerMembershipError || !callerMembership || callerMembership.role !== "admin") {
      return json({ error: "Only a currently signed-in organization admin can edit transactions." }, 403);
    }

    // Verify the entered credentials against an active admin account saved in TYAARA.
    // This intentionally does not require that account to be the browser session user.
    const { data: credentialAdmin, error: credentialLookupError } = await admin
      .from("org_memberships")
      .select("user_id,role,active")
      .eq("org_id", orgId)
      .eq("username", username)
      .eq("active", true)
      .maybeSingle();
    if (credentialLookupError) {
      console.error("Admin credential lookup failed", credentialLookupError.message);
      return json({ error: "Could not verify the TYAARA admin User ID." }, 500);
    }
    if (!credentialAdmin || credentialAdmin.role !== "admin") {
      return json({ error: "These credentials do not belong to an active TYAARA admin account." }, 401);
    }

    const { data: authUser, error: userError } = await admin.auth.admin.getUserById(credentialAdmin.user_id);
    const email = authUser?.user?.email;
    if (userError || !email) return json({ error: "The saved TYAARA admin account could not be verified." }, 401);

    const authClient = createClient(url, authKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: signedIn, error: passwordError } = await authClient.auth.signInWithPassword({ email, password });
    if (passwordError || signedIn.user?.id !== credentialAdmin.user_id) {
      return json({ error: "The TYAARA admin User ID or password is incorrect." }, 401);
    }
    await authClient.auth.signOut();

    if (body?.mode === "verify_transaction_removal" || body?.mode === "verify") {
      return json({ success: true, verified: true, action: "transaction_removal_verification_v2" });
    }

    if (body?.mode === "delete_event") {
      const eventId = String(body?.event_id || "");
      if (!eventId) return json({ error: "Event ID is required." }, 400);
      const trustedOrgId = callerMembership.org_id;
      const { data: existingEvent, error: eventLookupError } = await admin.from("events")
        .select("*").eq("id", eventId).eq("org_id", trustedOrgId).maybeSingle();
      if (eventLookupError) {
        console.error("Event lookup failed", {
          code: eventLookupError.code,
          message: eventLookupError.message,
          details: eventLookupError.details,
          hint: eventLookupError.hint,
        });
        return json({
          error: "Event lookup failed (" + (eventLookupError.code || "database") + "): " +
            (eventLookupError.message || "Unknown database error") +
            (eventLookupError.hint ? " Hint: " + eventLookupError.hint : "") +
            ". Nothing was deleted."
        }, 500);
      }
      if (!existingEvent) return json({ error: "Event not found in this organization." }, 404);

      // Never delete an event that is referenced by a transaction or fund assignment.
      const { data: linkedTransactions, error: transactionLinkError } = await admin.from("transactions")
        .select("id").eq("org_id", trustedOrgId).eq("event_id", eventId).limit(1);
      if (transactionLinkError) {
        console.error("Event transaction-link check failed", transactionLinkError.message);
        return json({ error: "Could not verify whether this event is linked to transactions. Nothing was deleted." }, 500);
      }
      const { data: linkedAssignments, error: assignmentLinkError } = await admin.from("fund_assignments")
        .select("id").eq("org_id", trustedOrgId).eq("event_id", eventId).limit(1);
      if (assignmentLinkError) {
        console.error("Event fund-assignment-link check failed", assignmentLinkError.message);
        return json({ error: "Could not verify whether this event is linked to fund assignments. Nothing was deleted." }, 500);
      }
      if ((linkedTransactions || []).length || (linkedAssignments || []).length) {
        return json({ error: "This event is linked to existing transactions or fund assignments. You can edit it, but cannot remove it until those links are cleared." }, 409);
      }
      const { error: deleteEventError } = await admin.from("events").delete()
        .eq("id", eventId).eq("org_id", trustedOrgId);
      if (deleteEventError) {
        console.error("Event deletion failed", deleteEventError.message);
        return json({ error: "Could not remove this event: " + deleteEventError.message }, 400);
      }
      return json({ success: true, event_id: eventId });
    }

    if (body?.mode === "delete") {
      const transactionId = String(body?.transaction_id || "");
      if (!transactionId) return json({ error: "Transaction ID is required." }, 400);
      const trustedOrgId = callerMembership.org_id;
      const { data: existing, error: lookupError } = await admin.from("transactions")
        .select("*").eq("id", transactionId).eq("org_id", trustedOrgId).maybeSingle();
      if (lookupError) return json({ error: "Could not load transaction for removal." }, 500);
      if (!existing) return json({ error: "Transaction not found." }, 404);
      const { error: archiveError } = await admin.from("transaction_deletion_history").insert({
        org_id: trustedOrgId,
        original_transaction_id: existing.id,
        transaction_snapshot: existing,
        removed_by: callerId
      });
      if (archiveError) {
        console.error("Transaction archive failed", archiveError.message);
        return json({ error: "Transaction was not removed because its history could not be saved: " + archiveError.message }, 500);
      }
      const { error: deleteError } = await admin.from("transactions").delete()
        .eq("id", transactionId).eq("org_id", trustedOrgId);
      if (deleteError) {
        console.error("Transaction delete failed", deleteError.message);
        return json({ error: "History was saved, but the active transaction could not be removed: " + deleteError.message }, 500);
      }
      return json({ success: true, transaction_id: transactionId, archived: true });
    }

    if (body?.mode === "delete_fund_assignment") {
      const assignmentId = String(body?.assignment_id || "");
      if (!assignmentId) return json({ error: "Fund assignment ID is required." }, 400);
      const trustedOrgId = callerMembership.org_id;
      const { data: existing, error: lookupError } = await admin.from("fund_assignments")
        .select("*").eq("id", assignmentId).eq("org_id", trustedOrgId).maybeSingle();
      if (lookupError) return json({ error: "Could not load fund assignment for removal." }, 500);
      if (!existing) return json({ error: "Fund assignment not found." }, 404);
      const { error: archiveError } = await admin.from("fund_assignment_deletion_history").insert({
        org_id: trustedOrgId,
        original_assignment_id: existing.id,
        assignment_snapshot: existing,
        removed_by: callerId
      });
      if (archiveError) {
        console.error("Fund assignment archive failed", archiveError.message);
        return json({ error: "Fund assignment was not removed because its history could not be saved: " + archiveError.message }, 500);
      }
      const { error: deleteError } = await admin.from("fund_assignments").delete()
        .eq("id", assignmentId).eq("org_id", trustedOrgId);
      if (deleteError) {
        console.error("Fund assignment delete failed", deleteError.message);
        return json({ error: "History was saved, but the active fund assignment could not be removed: " + deleteError.message }, 500);
      }
      return json({ success: true, assignment_id: assignmentId, archived: true });
    }

    if (body?.mode !== "update") return json({ error: "Unsupported transaction edit action." }, 400);
    const transactionId = String(body?.transaction_id || "");
    const input = body?.transaction || {};
    const amount = Number(input.amount);
    const date = String(input.transaction_date || "");
    const type = String(input.transaction_type || "");
    const payee = String(input.payee || "").trim();
    const category = String(input.category || "").trim();
    const paymentMode = String(input.payment_mode || "");
    const description = String(input.description || "");
    const eventId = input.event_id ? String(input.event_id) : null;

    if (!transactionId || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !["Income", "Expense"].includes(type) || !payee || !category ||
        !Number.isFinite(amount) || amount <= 0 ||
        !["Cash", "GPay", "PhonePe", "Paytm", "Bank transfer", "UPI", "Card", "Other"].includes(paymentMode)) {
      return json({ error: "Check the date, type, payee, category, amount and payment mode." }, 400);
    }
    // Resolve the organization from the authenticated admin membership and
    // the transaction row, never from a client-supplied organization value.
    const trustedOrgId = callerMembership.org_id;
    const { data: existingTransaction, error: transactionLookupError } = await admin
      .from("transactions").select("id,org_id")
      .eq("id", transactionId).eq("org_id", trustedOrgId).maybeSingle();
    if (transactionLookupError) {
      console.error("Transaction ownership lookup failed", transactionLookupError.message);
      return json({ error: "Could not verify transaction ownership." }, 500);
    }
    if (!existingTransaction) {
      return json({ error: "Transaction not found in the signed-in admin's organization." }, 404);
    }

    if (eventId) {
      const { data: event, error: eventError } = await admin.from("events")
        .select("id,org_id").eq("id", eventId).maybeSingle();
      if (eventError) {
        console.error("Event lookup failed", eventError.message);
        return json({ error: "Could not verify the selected event." }, 500);
      }
      if (!event) return json({ error: "The selected event no longer exists. Refresh Events and try again." }, 400);
      if (event.org_id !== trustedOrgId) {
        return json({ error: "The selected event belongs to a different organization. Refresh TYAARA and select an event from your current workspace." }, 403);
      }
    }
    const patch = {
      transaction_date: date,
      transaction_type: type,
      payee,
      category,
      amount,
      payment_mode: paymentMode,
      event_id: eventId,
      description,
    };
    const { data: updated, error: updateError } = await admin.from("transactions")
      .update(patch).eq("id", transactionId).eq("org_id", trustedOrgId).select("id").maybeSingle();
    if (updateError) {
      console.error("Admin transaction update failed", updateError.message);
      return json({ error: "Could not update this transaction. " + updateError.message }, 400);
    }
    if (!updated) return json({ error: "Transaction not found in this organization." }, 404);
    return json({ success: true, transaction_id: updated.id });
  } catch (error) {
    console.error("admin-edit-transaction failed", error);
    return json({ error: error instanceof Error ? error.message : "Transaction edit failed." }, 500);
  }
});
