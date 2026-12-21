# TYAARA WhatsApp report delivery

## Current supported behaviour

The PWA stores recipient details, report type, frequency, and a preferred reminder time. It does not run a background scheduler and does not send WhatsApp messages automatically. A user must open TYAARA, choose **Prepare & open WhatsApp**, review the prepared message, and tap **Send** in WhatsApp.

The saved time is a preference/reminder only. It is not a scheduled job, push notification, or delivery guarantee.

## Future automatic-delivery architecture

Automatic delivery is not enabled. A production implementation would require:

1. A WhatsApp Business Platform (Cloud API) business phone number and approved message templates where required.
2. A secure server-side Edge Function that creates the report from authorized organization data and calls the WhatsApp Cloud API.
3. A scheduled server-side job (for example, a Supabase scheduled function/cron) that checks due recipients using their timezone and frequency.
4. Server-side authorization and tenant isolation; never expose the WhatsApp access token in the PWA or GitHub repository.
5. Delivery status, retry handling, opt-in/consent records, and audit logs.
6. A cost and provider review before enabling it. WhatsApp Business Platform usage may incur charges and requires Meta business setup.

Do not represent saved reminder times as automatic delivery until all of the above are configured, tested, and monitored.
