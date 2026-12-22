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
    let secretKeyMap: Record<string, string> = {};
    try { secretKeyMap = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}"); } catch { secretKeyMap = {}; }
    const serviceKey = secretKeyMap.default || Object.values(secretKeyMap)[0] || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
    const metaToken = Deno.env.get("WHATSAPP_ACCESS_TOKEN");
    const phoneNumberId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");
    const apiVersion = Deno.env.get("WHATSAPP_API_VERSION");

    if (!url || !serviceKey) return json({ error: "Supabase server configuration is missing." }, 500);
    if (!metaToken || !phoneNumberId || !apiVersion) {
      return json({ error: "WhatsApp Business API is not configured yet. Add WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID and WHATSAPP_API_VERSION to Supabase Edge Function secrets." }, 503);
    }

    const authorization = req.headers.get("Authorization") || "";
    const accessToken = authorization.replace(/^Bearer\s+/i, "");
    if (!accessToken) return json({ error: "Sign in to TYAARA before sending." }, 401);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: auth, error: authError } = await admin.auth.getUser(accessToken);
    if (authError || !auth.user) return json({ error: "Your TYAARA session has expired. Sign in again." }, 401);

    const body = await req.json();
    const orgId = String(body?.org_id || "");
    const recipientId = String(body?.recipient_id || "");
    const filename = String(body?.filename || "TYAARA-Financial-Report.pdf").replace(/[^A-Za-z0-9._-]/g, "_");
    const pdfBase64 = String(body?.pdf_base64 || "");
    if (!orgId || !recipientId || !pdfBase64) return json({ error: "Missing organization, recipient or PDF file." }, 400);
    if (pdfBase64.length > 18_000_000) return json({ error: "PDF is too large for this send request. Keep it under approximately 13 MB." }, 413);

    const { data: membership, error: membershipError } = await admin
      .from("org_memberships")
      .select("role,active")
      .eq("org_id", orgId)
      .eq("user_id", auth.user.id)
      .eq("active", true)
      .maybeSingle();
    if (membershipError || !membership || membership.role !== "admin") {
      return json({ error: "Only an active TYAARA organization admin can send financial PDFs." }, 403);
    }

    const { data: recipient, error: recipientError } = await admin
      .from("whatsapp_report_recipients")
      .select("id,org_id,recipient_name,phone_number,is_enabled,whatsapp_opt_in")
      .eq("id", recipientId)
      .eq("org_id", orgId)
      .maybeSingle();
    if (recipientError || !recipient) return json({ error: "Saved WhatsApp recipient was not found for this organization." }, 404);
    if (!recipient.is_enabled) return json({ error: "This WhatsApp recipient is disabled." }, 400);
    if (recipient.whatsapp_opt_in !== true) return json({ error: "This recipient has not been marked as opted in. Edit the recipient and confirm their WhatsApp consent first." }, 400);
    if (!/^\d{10,15}$/.test(String(recipient.phone_number || ""))) return json({ error: "The saved recipient phone number is invalid." }, 400);

    let binary: string;
    try { binary = atob(pdfBase64); } catch { return json({ error: "The generated PDF data is invalid." }, 400); }
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    if (bytes.length < 5 || bytes[0] !== 0x25 || bytes[1] !== 0x50 || bytes[2] !== 0x44 || bytes[3] !== 0x46 || bytes[4] !== 0x2d) {
      return json({ error: "The attachment is not a valid PDF document." }, 400);
    }

    const form = new FormData();
    form.append("messaging_product", "whatsapp");
    form.append("file", new Blob([bytes], { type: "application/pdf" }), filename);
    const mediaResponse = await fetch(`https://graph.facebook.com/${apiVersion}/${phoneNumberId}/media`, {
      method: "POST",
      headers: { Authorization: `Bearer ${metaToken}` },
      body: form,
    });
    const mediaResult = await mediaResponse.json().catch(() => ({}));
    if (!mediaResponse.ok || !mediaResult.id) {
      console.error("WhatsApp media upload failed", mediaResult);
      return json({ error: mediaResult?.error?.message || "WhatsApp could not upload the PDF. Check the Meta token, phone number ID and permissions." }, 502);
    }

    const sendResponse = await fetch(`https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${metaToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: recipient.phone_number,
        type: "document",
        document: {
          id: mediaResult.id,
          filename,
          caption: "TYAARA financial report",
        },
      }),
    });
    const sendResult = await sendResponse.json().catch(() => ({}));
    if (!sendResponse.ok) {
      console.error("WhatsApp document send failed", sendResult);
      const detail = sendResult?.error?.message || "WhatsApp rejected the document message.";
      const code = sendResult?.error?.code;
      return json({
        error: code === 131047
          ? "WhatsApp's 24-hour customer-service window is closed for this recipient. An approved WhatsApp document template is required to start a new conversation."
          : detail,
      }, 502);
    }

    const messageId = sendResult?.messages?.[0]?.id || null;
    return json({ success: true, recipient_name: recipient.recipient_name, phone_number: recipient.phone_number, message_id: messageId, status: "accepted_by_whatsapp" });
  } catch (error) {
    console.error("send-whatsapp-pdf failed", error);
    return json({ error: error instanceof Error ? error.message : "WhatsApp PDF send failed." }, 500);
  }
});
