# TYAARA WhatsApp report delivery

## Manual sharing (still available)

The existing **Share PDF manually** and text-report options remain available. They open the iPhone share sheet or WhatsApp chat; the user chooses WhatsApp/contact and confirms sending.

## WhatsApp Business Cloud API PDF sending

The WhatsApp Reports screen has a separate **Send PDF via WhatsApp Business API** action on each enabled recipient. It generates the PDF in TYAARA and sends the PDF document through Meta's Cloud API after an admin confirmation. It does not use the iPhone share sheet.

### Required setup — not completed by a GitHub commit

1. Create/configure a Meta app with the WhatsApp product and connect the business phone number in WhatsApp Manager.
2. Obtain a WhatsApp Cloud API access token and the **Phone Number ID** for the sender. The token must have the required WhatsApp messaging and media permissions (normally `whatsapp_business_messaging`; ensure the app/business setup grants the needed access).
3. Apply `supabase/migrations/202612220002_whatsapp_report_opt_in.sql` in the Supabase SQL Editor. This adds the consent fields used by the sender.
4. Deploy `supabase/functions/send-whatsapp-pdf/index.ts` as the Supabase Edge Function named `send-whatsapp-pdf`. GitHub Pages does not deploy Edge Functions.
5. In Supabase Dashboard → Edge Functions → Secrets, set:
   - `WHATSAPP_ACCESS_TOKEN` — Meta Cloud API access token (keep private).
   - `WHATSAPP_PHONE_NUMBER_ID` — sender phone-number ID, not the public phone number.
   - `WHATSAPP_API_VERSION` — currently supported Graph API version, e.g. the version shown in the Meta app's API setup.
6. In TYAARA → WhatsApp Reports, edit each recipient and tick **Recipient has explicitly agreed to receive TYAARA reports on WhatsApp**. Save the recipient. The API send button remains disabled until this consent is recorded.
7. Test with Meta's allowed test recipient(s) first. Then use a real recipient only after they have opted in.

### Important WhatsApp policy and delivery limits

- The API sends a document message to the saved number. WhatsApp accepts free-form document messages only while the recipient's 24-hour customer-service window is open (for example, after the recipient has messaged the business). Outside that window, a pre-approved message template is required. This implementation does not yet create or send a document-header template.
- The user must have opted in to receive the business's WhatsApp messages. Do not tick the consent field unless the recipient actually agreed.
- WhatsApp/Meta pricing, business verification, display-name approval, template review, and account eligibility are controlled by Meta and may change. Confirm current charges and policy in WhatsApp Manager before using with customers.
- The Edge Function keeps the access token server-side. Never put Meta tokens or Supabase secret/service-role keys in `app.js`, GitHub, or the browser.
- A successful API response means WhatsApp accepted the message request; it is not proof that the recipient's device received or read the PDF. Delivery webhooks/status tracking are not implemented yet.

## Security

The Edge Function validates the caller's Supabase session, requires an active organization admin, checks that the recipient belongs to that same organization, verifies the recipient is enabled and opted in, validates the PDF signature, and keeps the Meta token server-side.
